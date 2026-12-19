# The Curator — Nền tảng đấu giá đồ cổ và nghệ thuật

Ứng dụng web đấu giá trực tuyến C2C dành cho cổ vật, di sản và tác phẩm nghệ thuật. Người bán đăng tải vật phẩm và theo dõi quá trình kiểm duyệt; người mua xác minh danh tính, đặt giá theo thời gian thực và thanh toán an toàn qua ví ký quỹ (Escrow). Quản trị viên điều phối toàn bộ hoạt động sàn, xét duyệt phiên đấu giá và xử lý khiếu nại.

## Mục lục

- [Tính năng chính](#tính-năng-chính)
- [Công nghệ sử dụng](#công-nghệ-sử-dụng)
- [Cấu trúc dự án](#cấu-trúc-dự-án)
- [Yêu cầu hệ thống](#yêu-cầu-hệ-thống)
- [Cài đặt và chạy với Docker Compose](#cài-đặt-và-chạy-với-docker-compose)
- [Cài đặt khi phát triển cục bộ](#cài-đặt-khi-phát-triển-cục-bộ)
- [Tích hợp tùy chọn](#tích-hợp-tùy-chọn)
- [Luồng đấu giá và thanh toán ký quỹ](#luồng-đấu-giá-và-thanh-toán-ký-quỹ)
- [Kiểm thử](#kiểm-thử)
- [Giới hạn hiện tại](#giới-hạn-hiện-tại)
- [Tài liệu chuyên đề](#tài-liệu-chuyên-đề)

## Tính năng chính

- **Tài khoản và bảo mật**: Đăng ký, đăng nhập bằng JWT, quên mật khẩu với OTP qua email (Mailtrap) và bảo vệ giao dịch ví bằng mã PIN 6 số (Firebase Authentication).
- **Xác minh danh tính (eKYC)**: Tải lên ảnh CCCD hai mặt để trích xuất thông tin qua OCR/QR (PaddleOCR, ZXing) và hỗ trợ nhập số CCCD dự phòng.
- **Đấu giá theo thời gian thực**: Cập nhật lượt trả giá trực tiếp qua WebSocket (`/auctions/ws/{auction_id}`), thanh thông báo vượt giá tức thì và tự động gia hạn chống giật giá phút chót.
- **Kiểm duyệt phiên đấu giá**: Kết hợp tác vụ nền Celery và Gemini AI (tùy chọn) để tự động đánh giá nội dung, hình ảnh hoặc chuyển sang hàng chờ quản trị viên duyệt thủ công.
- **Ví ký quỹ Escrow và đơn hàng**: Giữ tiền cọc khi đặt giá, tự động lập biên bản thắng cuộc, thanh toán ký quỹ trong 24 giờ, cập nhật vận đơn, xác nhận nhận hàng và khiếu nại có ảnh bằng chứng.
- **Bảng quản trị (`/admin`)**: Thống kê tổng quan theo ngày, quản lý người dùng, danh mục, vật phẩm, phiên đấu giá, hóa đơn, ví, giao dịch, thông báo hệ thống, nhật ký quản trị và phân xử khiếu nại.

## Công nghệ sử dụng

| Tầng | Công nghệ |
| --- | --- |
| Giao diện (Frontend) | React 18, Vite 4, React Router 6, Tailwind CSS 3, Lucide React, Axios |
| Máy chủ API (Backend) | FastAPI, Uvicorn, PyMongo, Pydantic v2, WebSockets, APScheduler |
| Cơ sở dữ liệu | MongoDB 6.0 (`auction_db`) |
| Hàng đợi và tác vụ nền | Redis, Celery 5 |
| Xử lý ảnh và AI | PaddleOCR, OpenCV, ZXing, Google Gemini (`google-genai`) |
| Xác thực nâng cao | Firebase Admin SDK / Firebase Web SDK, PyJWT, Passlib (bcrypt) |
| Triển khai cục bộ | Docker, Docker Compose |

## Cấu trúc dự án

```text
WebsiteDauGia/
├── backend/
│   ├── app/
│   │   ├── api/            # Các router FastAPI (auth, auctions, wallet, orders, ekyc, admin)
│   │   ├── core/           # Cấu hình, kết nối MongoDB/Redis, bảo mật JWT, WebSocket
│   │   ├── models/         # Schema dữ liệu, enum và mô hình miền nghiệp vụ
│   │   ├── services/       # Logic nghiệp vụ (ví, đấu giá, kiểm duyệt, reset mật khẩu)
│   │   ├── worker/         # Celery app và tác vụ kiểm duyệt bất đồng bộ
│   │   └── main.py         # Điểm khởi chạy ứng dụng FastAPI
│   ├── tests/              # Bộ kiểm thử đơn vị và tích hợp (unittest)
│   ├── Dockerfile
│   └── requirements.txt
├── frontend/
│   ├── public/             # Tài nguyên tĩnh (ảnh hero, favicon)
│   ├── src/
│   │   ├── api/            # Axios client và hàm gọi API quản trị
│   │   ├── components/     # Layout, AuctionCard, AdminLayout, AdminGuard
│   │   ├── lib/            # Khởi tạo Firebase client
│   │   ├── pages/          # Các trang người dùng và trang quản trị (/admin)
│   │   ├── App.jsx         # Khai báo định tuyến
│   │   └── index.css       # Tailwind CSS và design tokens giao diện
│   ├── Dockerfile
│   ├── package.json
│   └── tailwind.config.js
├── .env.example            # Mẫu biến môi trường
├── docker-compose.yml      # Điều phối frontend, backend, db, redis, worker
├── ADMIN_GUIDE.md
├── EKYC_GUIDE.md
├── GEMINI_MODERATION_GUIDE.md
├── CHUONG_3_UNG_DUNG_NOSQL.md
└── README.md
```

## Yêu cầu hệ thống

- Docker và Docker Compose (khuyến nghị khi chạy đầy đủ dịch vụ).
- Nếu phát triển trực tiếp trên máy:
  - Python 3.11+
  - Node.js 18+ và npm
  - MongoDB 6.0+ và Redis

## Cài đặt và chạy với Docker Compose

1. Sao chép tệp biến môi trường mẫu tại thư mục gốc:

   ```sh
   cp .env.example .env
   ```

   Trên PowerShell:

   ```powershell
   Copy-Item .env.example .env
   ```

2. Mở `.env` và đặt `JWT_SECRET_KEY` riêng. Nếu muốn tự động khởi tạo tài khoản quản trị, điền đủ bốn biến `ADMIN_BOOTSTRAP_*` theo [hướng dẫn quản trị](ADMIN_GUIDE.md#4-khởi-tạo-tài-khoản-admin). Để trống cả bốn biến nếu chưa cần.

3. Khởi động toàn bộ dịch vụ:

   ```sh
   docker compose up -d --build
   docker compose ps
   ```

   Lần dựng đầu tiên có thể mất thêm thời gian để tải và cài đặt các thư viện OCR (PaddleOCR, OpenCV).

4. Truy cập ứng dụng:

   - Trang chủ: [http://localhost:5173](http://localhost:5173)
   - Trang quản trị: [http://localhost:5173/admin](http://localhost:5173/admin)
   - Tài liệu API (Swagger UI): [http://localhost:8000/docs](http://localhost:8000/docs)

| Dịch vụ | Vai trò | Cổng trên máy |
| --- | --- | --- |
| `frontend` | React, Vite, Tailwind CSS | 5173 |
| `backend` | FastAPI, PyMongo, WebSocket và APScheduler | 8000 |
| `db` | MongoDB 6.0 (`auction_db`) | 27017 |
| `redis` | Bộ nhớ đệm và hàng đợi Celery | 6379 |
| `worker` | Xử lý kiểm duyệt phiên bằng Celery | — |

Một số lệnh vận hành thường dùng:

```sh
docker compose logs -f backend worker   # Xem nhật ký API và worker
docker compose down                   # Dừng dịch vụ nhưng giữ lại dữ liệu volume
```

> Lưu ý: Docker gắn thư mục `backend/` vào `/app`, vì vậy ảnh tải lên cục bộ tại `/app/uploads` nằm trong `backend/uploads/` trên máy host.

## Cài đặt khi phát triển cục bộ

Bạn có thể chỉ chạy MongoDB và Redis bằng Docker:

```sh
docker compose up -d db redis
```

### 1. Backend (FastAPI)

Trên macOS/Linux:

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

Trên Windows PowerShell:

```powershell
cd backend
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
$env:MONGODB_URL = "mongodb://localhost:27017/auction_db"
$env:REDIS_HOST = "localhost"
$env:REDIS_URL = "redis://localhost:6379/0"
python -m uvicorn app.main:app --reload --port 8000
```

> Nếu PaddleOCR hoặc OpenCV thiếu thư viện hệ thống, tham khảo [backend/Dockerfile](backend/Dockerfile) để xem danh sách gói cần cài. Khi chạy từ `backend/`, ứng dụng đọc cấu hình từ `.env` và `../.env`.

### 2. Celery Worker (tùy chọn khi bật kiểm duyệt tự động)

Mở terminal mới trong `backend/`, kích hoạt môi trường ảo, đặt cùng các biến kết nối như API và chạy:

```sh
celery -A app.worker.celery_app worker --loglevel=info
```

### 3. Frontend (React + Vite)

```sh
cd frontend
npm ci
npm run dev
```

Kiểm tra bản dựng sản xuất:

```sh
npm run build
```

## Tích hợp tùy chọn

| Tính năng | Cấu hình cần thiết |
| --- | --- |
| Đặt lại mật khẩu qua email | Khai báo các biến `MAILTRAP_*` để gửi mã OTP 6 chữ số. |
| Thiết lập và xác thực mã PIN ví | Cấu hình Firebase Authentication ở frontend và đặt tệp `backend/firebase-admin.json` ở backend. |
| Lưu trữ hình ảnh | Thiết lập `IMGBB_API_KEY` để tải ảnh lên ImgBB. Nếu thiếu khóa hoặc tải lỗi, backend lưu tạm tại `backend/uploads/`. |
| Kiểm duyệt phiên bằng Gemini AI | Thiết lập `GEMINI_API_KEY` và bật `GEMINI_FREE_TIER_DATA_CONSENT`. Nếu chưa cấu hình, phiên sẽ chờ quản trị viên duyệt. Xem [hướng dẫn Gemini](GEMINI_MODERATION_GUIDE.md). |

> **Bảo mật**: Không đưa `.env`, khóa dịch vụ (`firebase-admin.json`) hoặc ảnh định danh người dùng lên Git. Đường dẫn `/uploads/` hiện được phục vụ công khai; hãy dùng ảnh giả lập khi thử nghiệm [xác minh CCCD](EKYC_GUIDE.md).

## Luồng đấu giá và thanh toán ký quỹ

1. **Đăng ký và xác minh**: Người dùng tạo tài khoản tại `/login`, quản lý ví tại `/profile` và hoàn tất eKYC tại `/ekyc` trước khi đăng bán hoặc đặt giá.
2. **Tạo và duyệt phiên**: Người bán tạo phiên tại `/auctions/create` và theo dõi trạng thái kiểm duyệt tại `/my-auctions`. Nếu thời gian bắt đầu dự kiến đã qua, người bán cần xác nhận lịch mới.
3. **Đặt giá trực tuyến**: Người mua theo dõi phiên tại `/auctions`. Lượt đặt giá đầu tiên sẽ giữ tiền cọc. Trang chi tiết nhận biến động giá theo thời gian thực qua WebSocket `/auctions/ws/{auction_id}`.
4. **Chốt phiên và thanh toán**: APScheduler quét mỗi phút để mở phiên, đóng phiên và kiểm tra biên bản quá hạn. Người thắng cuộc có 24 giờ để thanh toán; tiền cọc được khấu trừ trực tiếp vào giá trị đơn hàng và chuyển vào ví ký quỹ.
5. **Giao nhận và khiếu nại**: Khi đơn ở trạng thái đang giao, người mua chọn **Đã nhận hàng** để giải ngân cho người bán (sau khi trừ phí sàn) hoặc **Khiếu nại** để quản trị viên phân xử.

| Trạng thái khiếu nại | Xử lý tiền ký quỹ | Trạng thái đơn |
| --- | --- | --- |
| Chờ quản trị viên | Tiếp tục phong tỏa toàn bộ tiền | `DISPUTED` |
| Chấp nhận | Hoàn đủ tiền cho người mua (gồm tiền cọc) | `REFUNDED` |
| Từ chối | Giải ngân cho người bán sau phí, giữ nguyên điểm người mua | `COMPLETED` |

Quản trị viên bắt buộc nhập lý do cho mọi quyết định. Xem chi tiết tại [hướng dẫn xử lý khiếu nại](ADMIN_GUIDE.md#xử-lý-khiếu-nại-đơn-hàng).

## Kiểm thử

Từ thư mục `backend/`, kích hoạt môi trường Python đã cài đặt thư viện và chạy:

```sh
TEST_MONGODB_URL=mongodb://localhost:27017 python -m unittest discover -s tests -v
```

Trên Windows PowerShell:

```powershell
$env:TEST_MONGODB_URL = "mongodb://localhost:27017"
python -m unittest discover -s tests -v
```

Các ca kiểm thử tích hợp sẽ tự tạo và xóa cơ sở dữ liệu tạm riêng. Nếu không thiết lập `TEST_MONGODB_URL`, `unittest` sẽ bỏ qua nhóm kiểm thử tích hợp này.

## Giới hạn hiện tại

- `POST /wallets/deposit` cộng tiền trực tiếp vào ví nhằm phục vụ kiểm thử; hệ thống chưa kết nối cổng thanh toán ngân hàng thật.
- MongoDB trong Docker Compose chạy ở chế độ standalone. Nếu tiến trình dừng giữa chừng khi đang cập nhật ví, cần đối soát số dư, lịch sử giao dịch và trạng thái đơn trước khi xử lý tiếp.
- APScheduler chạy trực tiếp trong tiến trình API. Khi triển khai thực tế, chỉ nên chạy một tiến trình lập lịch để tránh thực thi trùng tác vụ.
- Trước khi đưa lên môi trường sản xuất, cần thay khóa JWT mặc định, giới hạn CORS và kiểm soát quyền truy cập cho ảnh cá nhân/CCCD.

## Tài liệu chuyên đề

- [Hướng dẫn quản trị, phân quyền và xử lý khiếu nại](ADMIN_GUIDE.md)
- [Hướng dẫn xác minh CCCD (eKYC) và lưu trữ ảnh](EKYC_GUIDE.md)
- [Hướng dẫn kiểm duyệt phiên đấu giá bằng Gemini AI](GEMINI_MODERATION_GUIDE.md)
- [Chương 3: Mô hình dữ liệu và truy vấn MongoDB](CHUONG_3_UNG_DUNG_NOSQL.md)
