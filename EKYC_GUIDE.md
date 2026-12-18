# Hướng dẫn eKYC CCCD The Curator

> Tài liệu ghi lại luồng eKYC đã chỉnh sửa trong dự án, cách khởi động và giới hạn hiện tại. Hệ thống chỉ trích xuất thông tin để người dùng rà soát; kết quả OCR/QR **không đồng nghĩa với xác minh danh tính**.

## 1. Từ luồng cũ đến hiện tại

Luồng cũ gọi FPT.AI để lấy số CCCD, cho phép nhập số dự phòng, tải ảnh lên dịch vụ lưu trữ bên ngoài và tự đặt trạng thái tài khoản thành `VERIFIED`.

Luồng hiện tại bỏ gọi FPT.AI trong eKYC và xử lý ảnh trên backend bằng PaddleOCR và ZXing-C++. Endpoint không lưu ảnh/kết quả, không sửa trạng thái xác minh trong database và không tự xác nhận danh tính. Hàm lưu ảnh dùng chung vẫn được giữ cho ảnh sản phẩm và ảnh khiếu nại; luồng eKYC không gọi hàm đó.

## 2. Các file liên quan

- `backend/app/api/ekyc.py`: endpoint, JWT, đọc file theo giới hạn dung lượng và trả lỗi HTTP an toàn.
- `backend/app/services/ekyc_service.py`: kiểm tra ảnh, OCR hai mặt, đọc QR từ cả hai mặt, phân tích trường và đối chiếu.
- `backend/app/main.py`: khởi tạo PaddleOCR một lần trong vòng đời FastAPI.
- `backend/app/core/config.py`: cấu hình `EKYC_MAX_IMAGE_MB` (mặc định 10 MB).
- `backend/requirements.txt`: PaddlePaddle, PaddleOCR, Pillow, NumPy và ZXing-C++.
- `backend/Dockerfile`: cài các thư viện hệ thống cần cho OpenCV, gồm `libgl1` và `libglib2.0-0`.
- `docker-compose.yml`: gắn volume `paddleocr_models` để giữ model dưới `/root/.paddleocr` qua các lần tạo lại container.
- `frontend/src/pages/EKyc.jsx`: hai khung ảnh, preview, trạng thái xử lý, trường kết quả có thể sửa và phần đối chiếu.
- `backend/.env.example`: ví dụ các biến môi trường backend.

## 3. Khởi động bằng Docker Compose

Tại thư mục gốc dự án:

```powershell
docker compose up -d --build backend frontend
```

Nếu MongoDB và Redis chưa chạy, Compose sẽ khởi động các dịch vụ phụ thuộc. Backend cần truy cập Docker Hub để build image và truy cập máy chủ model PaddleOCR trong lần khởi động đầu. Khi DNS không phân giải được `registry-1.docker.io`, cần khắc phục mạng/DNS Docker trước khi build.

Xem log khởi động backend:

```powershell
docker compose logs -f backend
```

Đợi dòng `Application startup complete.`. Lần đầu PaddleOCR tải model nên có thể lâu hơn; những lần khởi động sau dùng volume cache. Các địa chỉ mặc định:

- Frontend: http://localhost:5173
- Swagger: http://localhost:8000/docs

## 4. Chạy backend và frontend riêng

Khởi động MongoDB và Redis trước (ví dụ dùng Compose):

```powershell
docker compose up -d db redis
```

Backend cần Python 3.11 và các thư viện hệ thống tương đương `libgl1`/`libglib2.0-0`. Trên Windows, PaddlePaddle và OpenCV phải được cài đúng với môi trường Python; dùng Docker là cách chạy đã được kiểm tra trong dự án.

```powershell
cd backend
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

Mở cửa sổ terminal khác:

```powershell
cd frontend
npm ci
npm run dev
```

Sau đó truy cập http://localhost:5173 và đăng nhập.

## 5. Gọi API

Endpoint là `POST /ekyc/verify`, không mở trực tiếp URL trên thanh địa chỉ vì trình duyệt gửi `GET`. Request là `multipart/form-data` có hai trường bắt buộc:

- `front_image`
- `back_image`

Endpoint yêu cầu JWT của tài khoản đã đăng nhập. Frontend tự đính kèm token qua API client hiện có. Trong Swagger, đăng nhập/authorize trước rồi gọi endpoint với cả hai ảnh.

Phản hồi gồm `success`, `status`, `message`, `data`, `qr` và `comparison`. Các trạng thái có thể gặp:

- `NEEDS_REVIEW`: có kết quả cần người dùng rà soát hoặc thông tin đối chiếu không khớp.
- `QR_NOT_READABLE`: không phát hiện QR ở hai ảnh.
- `OCR_NOT_READABLE`: không đọc được dữ liệu mặt trước.

Mã lỗi HTTP: `400` ảnh không hợp lệ, `413` vượt giới hạn, `422` thiếu trường multipart, `401` chưa xác thực, `503` dịch vụ OCR chưa khởi tạo và `500` lỗi xử lý chung. Nội dung lỗi gửi cho frontend không chứa stack trace.

## 6. Cải thiện thời gian xử lý

- Model được khởi tạo một lần khi backend chạy, không khởi tạo ở mỗi request.
- Volume `paddleocr_models` giữ cache model qua lần tạo lại backend.
- OCR dùng ảnh thu nhỏ tối đa 1.800 px mỗi chiều; ảnh gốc mặt sau vẫn dùng cho QR.
- OCR giới hạn 2 luồng CPU và bật MKL-DNN.
- Hai ảnh được OCR tuần tự trên cùng predictor để tránh gọi đồng thời vào model dùng chung.

Lần đầu khởi tạo model vẫn phải tải các model cần thiết. Tốc độ nhận diện thực tế còn phụ thuộc CPU, dung lượng/kích thước ảnh và tài nguyên máy. Chưa có benchmark trên nhiều thiết bị.

## 7. Bảo mật và lưu trữ

- Endpoint dùng dependency JWT hiện có.
- Kiểm tra định dạng ảnh thực tế bằng Pillow, giới hạn mặc định 10 MB mỗi ảnh, xử lý EXIF orientation và giải phóng upload sau request.
- QR chỉ được quét trong bộ nhớ; nội dung QR và thông tin OCR không được ghi log.
- Lỗi xử lý được ghi log theo loại exception, không ghi nội dung exception hay dữ liệu định danh.
- eKYC không tải CCCD lên ImgBB/thư mục `uploads`, không đưa dữ liệu vào URL, không ghi dữ liệu vào database và không đổi `verification_status`.
- Kết quả sửa trên giao diện chỉ tồn tại trong trạng thái trang hiện tại, chưa được lưu hoặc gửi bước xác minh tiếp theo.

## 8. Trạng thái và phần chưa hoàn tất

Đã xác nhận backend Docker khởi động PaddleOCR sau khi bổ sung thư viện `libGL.so.1` cần cho OpenCV. Sau đó đã chỉnh luồng gọi model để tuần tự hóa inference, quét QR trên cả hai mặt và thêm log lỗi không chứa nội dung CCCD.

Ảnh lỗi gần nhất cho thấy request nhận `500`; log cũ chỉ ghi mã HTTP vì khi đó endpoint chưa ghi loại lỗi. Các sửa đổi chẩn đoán và xử lý đã được đưa vào mã, nhưng **chưa xác nhận lại bằng một request eKYC end-to-end sau sửa đổi mới nhất**. Nếu còn lỗi, xem log backend để tìm dòng `eKYC image processing failed (<loại lỗi>)` rồi tra stack trace ở môi trường phát triển an toàn, không bật log nội dung ảnh/QR.

Trích xuất hiện dựa trên OCR và regex, vì vậy có thể trả `null` hoặc nhận sai với ảnh mờ, góc chụp nghiêng, bố cục/giấy tờ khác phiên bản hay OCR tách nhãn và giá trị thành nhiều dòng. QR được kiểm tra theo một cấu trúc CCCD phổ biến; đây không phải kiểm tra tính xác thực của giấy tờ. Cần người có thẩm quyền rà soát trước khi thay đổi tài khoản sang trạng thái đã xác minh.
