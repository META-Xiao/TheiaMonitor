# Theia IPM 与 MCU 通信协议 v1

`docs/ipm-mcu-v1.template.json` 是 TheiaMonitor 与 Trace-Vector 共用的简洁配置模板，适用于 `188 × 120` 的图像。

- `homography_image_to_output_px` 将原图像素坐标 `(列, 行)` 映射到未进行近端横向校正的 IPM 输出像素坐标 `(x, y)`。
- 输出坐标中，`x` 向右增加，`y` 向下增加。
- `near_lateral_correction` 在原图边线完成单应变换后应用。该校正已经包含在 MCU 的 IPM LUT 中。
- 对于原图行坐标 `row`，先计算 `t = clamp((row - source_row_start_px) / (source_row_end_px - source_row_start_px), 0, 1)`，再计算 `scale = scale_start + t * (scale_end - scale_start)`。
- 校正后的输出坐标为 `x = center_output_x_px + (x - center_output_x_px) * scale`，`y` 保持不变。
- `ground_plane_source_valid_rect_px_xyxy` 描述允许采样的原图区域。存在 `excluded_source_rect_px_xyxy` 时，该区域会在生成的 IPM 图像中清零。
- 原图坐标系中的 Codec 7 边线需要依次应用单应变换和近端横向校正。
- IPM 坐标系中的 Codec 7 边线已经是 MCU 校正后的坐标，在 IPM 视图中直接绘制。将它们显示回原图视图时，上位机只反解一次近端横向校正，然后再反解单应矩阵。
- 生成 IPM 图像时使用校正变换的逆映射，通过迭代恢复未校正的输出 `x` 后，再从原图采样。
- `linear_sampling` 用于选择图像采样时是否使用线性插值。

协议包含版本号，Trace-Vector 可以在应用标定参数前拒绝不支持的版本。
