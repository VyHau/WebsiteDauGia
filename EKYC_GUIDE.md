# Xác minh CCCD trong The Curator

Sau khi [khởi động ứng dụng](README.md#chạy-bằng-docker-compose), đăng nhập và mở [trang eKYC](http://localhost:5173/ekyc). Chọn ảnh mặt trước và mặt sau. Khi thử nghiệm, dùng ảnh và thông tin giả lập vì hệ thống lưu cả hai ảnh và số giấy tờ.

## Dữ liệu gửi lên

[`POST /ekyc/verify`](backend/app/api/ekyc.py) yêu cầu JWT của người dùng và dữ liệu `multipart/form-data`.

| Trường | Yêu cầu |
| --- | --- |
| `front_image` | Ảnh mặt trước, bắt buộc |
| `back_image` | Ảnh mặt sau, bắt buộc |

Mỗi ảnh tối đa 10 MB. Giao diện chuyển ảnh mà trình duyệt mở được sang JPEG trước khi gửi. Nếu không mở được ảnh, hãy xuất lại thành JPG hoặc PNG và chọn lại đúng mặt bị lỗi.

[Dịch vụ đọc ảnh](backend/app/services/ekyc_service.py) kiểm tra cả hai ảnh và quét mã QR bằng ZXing. Nếu hai mã cho hai số CCCD khác nhau, API yêu cầu chọn lại đúng cặp ảnh. Khi không có mã QR phù hợp, PaddleOCR đọc số trên mặt trước. Lần chạy OCR đầu tiên có thể cần tải mô hình.

API chỉ dùng số 12 chữ số đọc được từ ảnh. Nếu không đọc được, tài khoản giữ nguyên trạng thái và người dùng cần chọn ảnh rõ hơn. Nếu dịch vụ OCR không hoạt động, API trả HTTP 503. Hệ thống vẫn kiểm tra trùng số CCCD giữa các tài khoản.

## Kết quả và lưu trữ

Khi thành công, API trả về `message`, `id_card` và `auto_detected`. Giá trị `auto_detected` luôn là `true`. Trong MongoDB, ứng dụng cập nhật tài liệu của người dùng trong `users`.

| Trường | Giá trị |
| --- | --- |
| `identity_card` | Số giấy tờ |
| `identity_front_image`, `identity_back_image` | URL ảnh hai mặt |
| `verification_status` | `VERIFIED` |

Ảnh được tải lên ImgBB nếu có khóa và yêu cầu thành công. Nếu không, backend lưu ảnh trong `backend/uploads/` và trả URL dưới `/uploads/`. Xóa ảnh tại đây có thể làm hỏng liên kết đã lưu trong MongoDB.

## Giới hạn

- Trạng thái `VERIFIED` được cấp tự động. Việc đọc QR hoặc OCR chưa chứng minh giấy tờ là thật hoặc thuộc về người gửi.
- [FastAPI](backend/app/main.py) phục vụ `/uploads/` công khai. Trước khi dùng giấy tờ thật, cần giới hạn quyền đọc ảnh và rà soát dữ liệu định danh trong log cũ.
