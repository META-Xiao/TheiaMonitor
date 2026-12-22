import { SerialPortManager, TcpPortManager, deviceNameFromInfo } from './port';
import { FrameParser, FrameParseError } from './parser';
import { TelemetryFrame, BAUDRATE } from './protocol';
import { performanceStatsEnabled, recordPerformanceSample } from './performanceStats';

export type SerialEvent =
  | { type: 'CONNECTED'; info?: Record<string, unknown> }
  | { type: 'DISCONNECTED' }
  | { type: 'PEER_CHANGED' }
  | { type: 'FRAME'; frame: TelemetryFrame }
  | { type: 'FRAME_ERROR'; error: FrameParseError }
  | { type: 'ERROR'; error: Error };

export type SerialEventHandler = (event: SerialEvent) => void;

export type TransportMode = 'serial' | 'tcp';

export class TelemetrySerialManager {
  private serialPort: SerialPortManager;
  private tcpPort: TcpPortManager;
  private frameParser: FrameParser;
  private eventHandlers: Set<SerialEventHandler> = new Set();
  private rawHandlers: Set<(data: Uint8Array) => void> = new Set();
  private isReading = false;
  private readAbortController: AbortController | null = null;
  private mode: TransportMode = 'serial';
  private tcpPeerConnected = false;
  private writeGeneration = 0;
  private writes = Promise.resolve();

  constructor() {
    // 旧固件需要逐帧确认，连续图传默认不回 TACK
    const imageAckEnabled = import.meta.env.VITE_THEIA_IMAGE_ACK === '1';
    this.serialPort = new SerialPortManager();
    this.tcpPort = new TcpPortManager();
    this.frameParser = new FrameParser();
    let lastTcpDataAt: number | null = null;
    this.tcpPort.onStreamReset(connected => {
      this.frameParser = new FrameParser();
      lastTcpDataAt = null;
      this.tcpPeerConnected = connected;
      this.writeGeneration++;
      this.emitEvent({ type: 'PEER_CHANGED' });
    });

    this.tcpPort.onData((data: Uint8Array) => {
      if (!this.isReading || this.mode !== 'tcp') return;
      const measure = performanceStatsEnabled();
      const startedAt = measure ? performance.now() : 0;
      const arrivalInterval = lastTcpDataAt === null ? null : startedAt - lastTcpDataAt;
      if (measure) {
        lastTcpDataAt = startedAt;
        recordPerformanceSample('tcp.chunk.bytes', data.length);
        if (arrivalInterval !== null) recordPerformanceSample('tcp.chunk.arrival-interval.ms', arrivalInterval);
      }

      const rawStartedAt = measure ? performance.now() : 0;
      let rawHandlerCount = 0;
      for (const h of this.rawHandlers) {
        rawHandlerCount++;
        try { h(data); } catch (e) { console.error(e); }
      }
      if (measure) {
        recordPerformanceSample('tcp.raw-handler.count', rawHandlerCount);
        recordPerformanceSample('tcp.raw-handlers.ms', performance.now() - rawStartedAt);
      }

      const parseStartedAt = measure ? performance.now() : 0;
      const results = this.frameParser.parse(data);
      if (measure) recordPerformanceSample('tcp.parse.ms', performance.now() - parseStartedAt);

      const dispatchStartedAt = measure ? performance.now() : 0;
      for (const result of results) {
        if (result instanceof FrameParseError) {
          this.emitEvent({ type: 'FRAME_ERROR', error: result });
        } else {
          if (imageAckEnabled && result.type === 'IMAGE') this.acknowledgeImage(result.frameId);
          this.emitEvent({ type: 'FRAME', frame: result });
        }
      }
      if (measure) {
        recordPerformanceSample('tcp.frames-per-chunk', results.length);
        recordPerformanceSample('tcp.frame-dispatch.ms', performance.now() - dispatchStartedAt);
        const processingTime = performance.now() - startedAt;
        recordPerformanceSample('tcp.chunk-processing.ms', processingTime);
        recordPerformanceSample('tcp.processing-exceeds-arrival-interval', arrivalInterval !== null && processingTime > arrivalInterval ? 1 : 0);
      }
    });

    this.tcpPort.onDisconnect(() => {
      this.tcpPeerConnected = false;
      if (this.mode === 'tcp') {
        this.writeGeneration++;
        this.isReading = false;
        this.emitEvent({ type: 'DISCONNECTED' });
      }
    });
  }

  /** TCP 图像校验通过后，按大端帧号回传 TACK */
  private acknowledgeImage(frameId: number): void {
    const ack = Uint8Array.of(0x54, 0x41, 0x43, 0x4b, frameId >> 8, frameId & 0xff);
    void this.tcpPort.write(ack).catch(error => {
      console.error('[Manager] Image ACK failed:', error);
    });
  }

  static isSerialSupported(): boolean {
    return SerialPortManager.isSupported();
  }

  static isTcpSupported(): boolean {
    return TcpPortManager.isSupported();
  }

  /** 请求选择串口 (仅 serial 模式) */
  async selectPort(): Promise<void> {
    await this.serialPort.requestPort();
  }

  /** 串口连接 (兼容旧 API) */
  async connect(baudRate: number = BAUDRATE): Promise<void> {
    await this.connectSerial(baudRate);
  }

  /** 串口连接 */
  async connectSerial(baudRate: number = BAUDRATE): Promise<void> {
    try {
      await this.serialPort.open(baudRate);
      this.mode = 'serial';
      const info = this.serialPort.getPortInfo();
      const name = info ? deviceNameFromInfo(info) : "Serial";
      this.emitEvent({ type: 'CONNECTED', info: { deviceName: name, transport: 'serial' } });
      this.startReadingSerial();
    } catch (error) {
      this.emitEvent({ type: 'ERROR', error: error instanceof Error ? error : new Error(String(error)) });
      throw error;
    }
  }

  /** TCP 连接 */
  async connectTcp(ip: string, port: number): Promise<void> {
    this.frameParser = new FrameParser();
    this.tcpPeerConnected = false;
    console.log('[Manager] connectTcp called:', ip, port);
    try {
      await this.tcpPort.connect(ip, port);
      console.log('[Manager] tcpPort.connect OK');
      this.mode = 'tcp';
      this.isReading = true;
      this.emitEvent({ type: 'CONNECTED', info: { deviceName: `${ip}:${port}`, transport: 'tcp' } });
    } catch (error) {
      console.error('[Manager] connectTcp failed:', error);
      this.emitEvent({ type: 'ERROR', error: error instanceof Error ? error : new Error(String(error)) });
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    this.writeGeneration++;
    this.tcpPeerConnected = false;
    this.isReading = false;
    if (this.readAbortController) { this.readAbortController.abort(); this.readAbortController = null; }
    if (this.mode === 'serial') await this.serialPort.close();
    else await this.tcpPort.close();
    this.emitEvent({ type: 'DISCONNECTED' });
  }

  isConnected(): boolean {
    return this.mode === 'serial' ? this.serialPort.getIsOpen() : this.tcpPort.getIsOpen();
  }

  getMode(): TransportMode { return this.mode; }

  on(handler: SerialEventHandler): () => void {
    this.eventHandlers.add(handler);
    return () => { this.eventHandlers.delete(handler); };
  }

  off(handler: SerialEventHandler): void { this.eventHandlers.delete(handler); }

  onRawData(handler: (data: Uint8Array) => void): () => void {
    this.rawHandlers.add(handler);
    return () => { this.rawHandlers.delete(handler); };
  }

  isVehicleWritable(): boolean {
    return this.isConnected() && (this.mode === 'serial' ? this.isReading : this.tcpPeerConnected);
  }

  async write(data: Uint8Array): Promise<void> {
    const generation = this.writeGeneration;
    const port = this.mode === 'serial' ? this.serialPort : this.tcpPort;
    const write = this.writes.then(() => {
      if (generation !== this.writeGeneration) throw new Error('Connection changed before write.');
      return port.write(data);
    });
    this.writes = write.catch(() => {});
    await write;
  }

  private startReadingSerial(): void {
    if (this.isReading) return;
    this.isReading = true;
    const controller = new AbortController();
    this.readAbortController = controller;
    this.readLoopSerial(controller.signal).catch((error) => {
      if ((error as Error).name !== 'AbortError') {
        this.emitEvent({ type: 'ERROR', error: error instanceof Error ? error : new Error(String(error)) });
      }
    }).finally(() => {
      if (this.mode !== 'serial' || this.readAbortController !== controller) return;
      this.isReading = false;
      this.readAbortController = null;
      this.writeGeneration++;
      this.emitEvent({ type: 'DISCONNECTED' });
      void this.serialPort.close().catch(error => console.error('Serial close failed:', error));
    });
  }

  private async readLoopSerial(signal: AbortSignal): Promise<void> {
    try {
      for await (const bytes of this.serialPort.readBytes()) {
        if (signal.aborted) break;
        for (const h of this.rawHandlers) {
          try { h(bytes); } catch (e) { console.error(e); }
        }
        const results = this.frameParser.parse(bytes);
        for (const result of results) {
          if (result instanceof FrameParseError) {
            this.emitEvent({ type: 'FRAME_ERROR', error: result });
          } else {
            this.emitEvent({ type: 'FRAME', frame: result });
          }
        }
      }
    } catch (error) {
      if (!signal.aborted) throw error;
    }
  }

  emit(event: SerialEvent): void { this.emitEvent(event); }

  private emitEvent(event: SerialEvent): void {
    for (const handler of this.eventHandlers) {
      try { handler(event); } catch (e) { console.error(e); }
    }
  }
}
