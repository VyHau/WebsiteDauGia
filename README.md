# The Curator

Ứng dụng đấu giá đồ cổ và tác phẩm nghệ thuật. Người bán đăng vật phẩm, người mua đặt giá và thanh toán qua ví ký quỹ. Quản trị viên kiểm duyệt phiên, theo dõi giao dịch và xử lý khiếu nại.

## Chạy bằng Docker Compose

Cài Docker có hỗ trợ Compose. Từ thư mục gốc, nếu chưa có `.env`, tạo bản sao của [`.env.example`](.env.example) và đặt `JWT_SECRET_KEY` riêng. Để tạo tài khoản quản trị, điền đủ bốn biến `ADMIN_BOOTSTRAP_*` theo [hướng dẫn Admin](ADMIN_GUIDE.md#4-khởi-tạo-tài-khoản-admin). Để trống cả bốn biến nếu chưa cần tài khoản này.

```sh
docker compose up -d --build
docker compose ps
```

Mở [trang chủ](http://localhost:5173), [trang quản trị](http://localhost:5173/admin) hoặc [Swagger UI](http://localhost:8000/docs). Lần chạy đầu có thể mất thêm thời gian cài thư viện OCR.

| Dịch vụ | Vai trò | Cổng trên máy |
| --- | --- | --- |
| `frontend` | React, Vite, Tailwind CSS | 5173 |
| `backend` | FastAPI, PyMongo, WebSocket và APScheduler | 8000 |
| `db` | MongoDB 6.0, cơ sở dữ liệu `auction_db` | 27017 |
| `redis` | Bộ nhớ đệm và hàng đợi Celery | 6379 |
| `worker` | Xử lý kiểm duyệt phiên bằng Celery | — |

Xem log bằng `docker compose logs -f backend worker`. Dừng bằng `docker compose down` để giữ các volume MongoDB và Redis. Docker gắn thư mục `backend/` vào `/app`, nên ảnh lưu tại `/app/uploads` nằm trong `backend/uploads/` trên máy.

## Chạy khi phát triển

Có thể chạy riêng MongoDB và Redis với `docker compose up -d db redis`. Các lệnh dưới đây dùng Python 3.11 và shell trên macOS hoặc Linux. Nếu PaddleOCR hoặc OpenCV thiếu thư viện hệ thống, dùng [Dockerfile của backend](backend/Dockerfile) để kiểm tra các gói cần cài.

Trong terminal thứ nhất, khởi động API.

```sh
cd backend
python3.11 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
export MONGODB_URL=mongodb://localhost:27017/auction_db
export REDIS_HOST=localhost
export REDIS_URL=redis://localhost:6379/0
python -m uvicorn app.main:app --reload --port 8000
```

Trên PowerShell, tạo môi trường với `py -3.11 -m venv .venv`, kích hoạt bằng `.\.venv\Scripts\Activate.ps1` và đặt các biến theo cú pháp `$env:REDIS_HOST = "localhost"`. Khi chạy từ `backend/`, ứng dụng đọc cấu hình trong `.env` và `../.env`.

Nếu bật kiểm duyệt bằng Gemini, mở thêm một terminal trong `backend/`, kích hoạt môi trường Python và đặt cùng các biến kết nối như API. Chạy `celery -A app.worker.celery_app worker --loglevel=info`.

Từ thư mục gốc, mở terminal riêng để khởi động giao diện.

```sh
cd frontend
npm ci
npm run dev
```

Giao diện gọi API ở cùng tên máy với trang web, cổng `8000`. Chạy `npm run build` trong `frontend/` để kiểm tra bản dựng.

## Tích hợp tùy chọn

| Tính năng | Cấu hình |
| --- | --- |
| Đặt lại mật khẩu | Cấu hình các biến `MAILTRAP_*` để gửi OTP qua email. |
| PIN ví | Cần Firebase Authentication trên trình duyệt và tệp `backend/firebase-admin.json` ở backend. |
| Lưu ảnh | Dùng `IMGBB_API_KEY` để tải lên ImgBB. Nếu thiếu khóa hoặc không tải được, backend ghi ảnh vào `backend/uploads/`. |
| Kiểm duyệt phiên | Nếu thiếu `GEMINI_API_KEY` hoặc chưa bật `GEMINI_FREE_TIER_DATA_CONSENT`, phiên chờ Admin duyệt. Xem [cấu hình Gemini](GEMINI_MODERATION_GUIDE.md). |
| Nạp tiền Stripe Sandbox | Cấu hình các biến `STRIPE_*` trong `.env` và chạy Stripe CLI. Xem [hướng dẫn Stripe](STRIPE_PAYMENT_GUIDE.md). |

Không đưa `.env`, khóa dịch vụ hoặc ảnh người dùng lên Git. Đường dẫn `/uploads/` được phục vụ công khai. Dùng ảnh giả lập khi thử [xác minh CCCD](EKYC_GUIDE.md).

## Luồng đấu giá và thanh toán

1. Đăng ký tại `/login`, quản lý hồ sơ và ví tại `/profile`. Người đăng bán và người đặt giá cần tài khoản đã xác minh.
2. Người bán tạo phiên tại `/auctions/create`, theo dõi kiểm duyệt và chỉnh sửa tại `/my-auctions`. Nếu thời gian dự kiến đã qua, kiểm tra yêu cầu xác nhận lịch mới.
3. Người mua chọn phiên tại `/auctions`. Lượt đặt giá đầu tiên giữ tiền cọc. Trang chi tiết nhận giá mới qua WebSocket `/auctions/ws/{auction_id}`.
4. APScheduler kiểm tra giờ mở và đóng phiên mỗi giây, kiểm tra biên bản quá hạn mỗi phút. Trang chủ và sàn đấu giá nhận cập nhật qua WebSocket `/auctions/ws` rồi tải lại danh sách theo bộ lọc hiện tại. Biên bản ghi thời hạn thanh toán 24 giờ. Khi thanh toán, hệ thống tính cả cọc vào giá trị đơn và chuyển tiền vào ví ký quỹ.
5. Khi đơn đang giao, người mua chọn **Đã nhận hàng** hoặc **Khiếu nại** trong hồ sơ. Xác nhận nhận hàng sẽ giải ngân cho người bán sau khi trừ phí sàn.

| Quyết định khi có khiếu nại | Tiền ký quỹ | Trạng thái đơn |
| --- | --- | --- |
| Chờ Admin | Tiếp tục giữ toàn bộ tiền | `DISPUTED` |
| Chấp nhận | Hoàn đủ tiền cho người mua, gồm tiền cọc | `REFUNDED` |
| Từ chối | Trả người bán sau phí, giữ nguyên điểm người mua | `COMPLETED` |

Admin phải nhập lý do cho cả hai quyết định. Xem [cách xử lý và đối soát](ADMIN_GUIDE.md#xử-lý-khiếu-nại-đơn-hàng).

## Kiểm thử

Từ `backend/`, kích hoạt môi trường Python đã cài các thư viện và chạy lệnh sau với MongoDB thử nghiệm.

```sh
TEST_MONGODB_URL=mongodb://localhost:27017 python -m unittest discover -s tests -v
```

Trên PowerShell, đặt `$env:TEST_MONGODB_URL = "mongodb://localhost:27017"` rồi chạy `python -m unittest discover -s tests -v`. Các ca tích hợp tạo và xóa cơ sở dữ liệu riêng. Khi thiếu `TEST_MONGODB_URL`, unittest bỏ qua các ca này.

## Giới hạn khi chạy thử

- `POST /wallets/deposit` và `/wallets/deposit/request` đã vô hiệu hóa. Nạp tiền dùng Stripe Checkout Sandbox và webhook; MongoDB standalone dùng cập nhật ví nguyên tử có khóa idempotency để phục hồi sau crash. Xem [hướng dẫn Stripe](STRIPE_PAYMENT_GUIDE.md).
- MongoDB trong Compose chạy độc lập. Các luồng hiện hữu khác vẫn không có transaction đa tài liệu. Biên bản cũ thiếu trường `status` có thể bị bỏ qua khi quét quá hạn.
- Backend chạy APScheduler trong tiến trình API. Chạy một tiến trình lập lịch để tránh xử lý cùng tác vụ nhiều lần.
- Trước khi triển khai, thay khóa JWT mặc định, giới hạn CORS và kiểm soát quyền truy cập ảnh cá nhân.

## Tài liệu chuyên đề

- [Quản trị, phân quyền và xử lý khiếu nại](ADMIN_GUIDE.md)
- [Xác minh CCCD và nơi lưu ảnh](EKYC_GUIDE.md)
- [Kiểm duyệt phiên bằng Gemini](GEMINI_MODERATION_GUIDE.md)
- [Chương 3. Mô hình và truy vấn MongoDB](CHUONG_3_UNG_DUNG_NOSQL.md)
