# Xác minh CCCD trong The Curator

Sau khi [khởi động ứng dụng](README.md#chạy-bằng-docker-compose), đăng nhập và mở [trang eKYC](http://localhost:5173/ekyc). Chọn ảnh mặt trước và mặt sau. Khi thử nghiệm, dùng ảnh và thông tin giả lập vì hệ thống lưu cả hai ảnh và số giấy tờ.

## Dữ liệu gửi lên

[`POST /ekyc/verify`](backend/app/api/ekyc.py) yêu cầu JWT của người dùng và dữ liệu `multipart/form-data`.

| Trường | Yêu cầu |
| --- | --- |
| `front_image` | Ảnh mặt trước, bắt buộc |
| `back_image` | Ảnh mặt sau, bắt buộc |
| `id_card_number` | Giá trị nhập tay dự phòng khi không đọc được số từ ảnh |

[Dịch vụ đọc ảnh](backend/app/services/ekyc_service.py) thử quét QR bằng ZXing trên mặt sau rồi mặt trước. Nếu chưa có kết quả, dịch vụ dùng PaddleOCR trên mặt trước. PaddleOCR khởi tạo khi cần và được dùng lại trong cùng tiến trình.

Nếu cả hai cách đều thất bại, API nhận giá trị nhập tay có ít nhất 9 ký tự sau khi bỏ khoảng trắng ở hai đầu. API từ chối nếu không tìm được số hợp lệ theo các bước trên, số đã gắn với tài khoản khác hoặc tài khoản hiện tại đã xác minh.

## Kết quả và lưu trữ

Khi thành công, API trả về `message`, `id_card` và `auto_detected`. Giá trị `auto_detected` là `false` nếu API dùng số nhập tay. Trong MongoDB, ứng dụng cập nhật tài liệu của người dùng trong `users`.

| Trường | Giá trị |
| --- | --- |
| `identity_card` | Số giấy tờ |
| `identity_front_image`, `identity_back_image` | URL ảnh hai mặt |
| `verification_status` | `VERIFIED` |

Ảnh được tải lên ImgBB nếu có khóa và yêu cầu thành công. Nếu không, backend lưu ảnh trong `backend/uploads/` và trả URL dưới `/uploads/`. Xóa ảnh tại đây có thể làm hỏng liên kết đã lưu trong MongoDB.

## Giới hạn

- Trạng thái `VERIFIED` được cấp tự động. Việc đọc QR, OCR hoặc nhận số nhập tay chưa chứng minh giấy tờ là thật hoặc thuộc về người gửi.
- [FastAPI](backend/app/main.py) phục vụ `/uploads/` công khai. Log của dịch vụ có thể chứa số CCCD, nội dung QR và văn bản OCR. Trước khi dùng giấy tờ thật, cần giới hạn quyền đọc ảnh và loại dữ liệu định danh khỏi log.
