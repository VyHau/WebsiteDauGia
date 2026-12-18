# The Curator

The Curator là ứng dụng web đấu giá trực tuyến dành cho đồ cổ và hiện vật nghệ thuật. Dự án gồm giao diện React, API FastAPI và MongoDB; Redis/Celery được cấu hình cho xử lý nền. Các luồng hiện có bao gồm tài khoản, phiên đấu giá và đặt giá, ví, hóa đơn/đơn hàng, khiếu nại và trích xuất thông tin CCCD bằng eKYC.

> Đây là mã nguồn ứng dụng đang phát triển. Một số tích hợp tài chính, Firebase và eKYC cần được cấu hình và rà soát trước khi dùng trong môi trường thật. Xem mục [Giới hạn và lưu ý](#giới-hạn-và-lưu-ý).

## Mục lục

- [Tính năng](#tính-năng)
- [Công nghệ](#công-nghệ)
- [Kiến trúc](#kiến-trúc)
- [Chạy bằng Docker Compose](#chạy-bằng-docker-compose)
- [Chạy riêng frontend và backend](#chạy-riêng-frontend-và-backend)
- [Cấu hình](#cấu-hình)
- [Các trang giao diện](#các-trang-giao-diện)
- [API chính](#api-chính)
- [Admin Dashboard](#admin-dashboard)
- [Mô hình dữ liệu](#mô-hình-dữ-liệu)
- [Tác vụ định kỳ và thời gian thực](#tác-vụ-định-kỳ-và-thời-gian-thực)
- [Cấu trúc thư mục](#cấu-trúc-thư-mục)
- [Tài liệu liên quan](#tài-liệu-liên-quan)
- [Giới hạn và lưu ý](#giới-hạn-và-lưu-ý)

## Tính năng

- Đăng ký, đăng nhập bằng username/mật khẩu và xác thực API bằng JWT Bearer token.
- Duyệt danh sách, danh mục, chi tiết và lịch sử trả giá của các phiên đấu giá.
- Đăng sản phẩm đấu giá với ảnh, giá khởi điểm, bước giá, tiền đặt cọc và thời gian bắt đầu/kết thúc.
- Đặt giá và nhận thông tin phiên qua WebSocket.
- Quản lý ví, số dư khả dụng/đóng băng, nạp tiền nội bộ và thiết lập PIN có bước xác thực Firebase.
- Theo dõi hóa đơn, đơn mua/bán, vận chuyển, xác nhận nhận hàng và khiếu nại.
- Trích xuất số CCCD từ QR hoặc OCR trên ảnh mặt trước bằng ZXing-C++ và PaddleOCR.
- Gửi một số thông báo cập nhật qua WebSocket.
- Admin Dashboard tại `/admin` với số liệu tổng hợp từ MongoDB, danh sách phân trang và công cụ vận hành có phân quyền.
- Gemini AI hỗ trợ kiểm duyệt văn bản/ảnh đấu giá qua Celery; mặc định chờ Admin duyệt, không tự động phê duyệt.
- Customer theo dõi kết quả, chỉnh sửa và gửi lại phiên tại `/my-auctions`.

## Công nghệ

| Phần | Công nghệ |
| --- | --- |
| Frontend | React 18, Vite, React Router, Axios, Tailwind CSS, Lucide |
| Backend | Python 3.11, FastAPI, Pydantic Settings, PyMongo |
| Cơ sở dữ liệu | MongoDB 6.0 trong cấu hình Docker Compose |
| Cache/message broker | Redis |
| Tác vụ nền | Celery/Redis xử lý moderation; APScheduler chạy các tác vụ đấu giá và quét khôi phục job |
| eKYC | PaddleOCR, ZXing-C++, Pillow, OpenCV |
| Xác thực PIN | Firebase Authentication phía client và Firebase Admin SDK phía backend |
| Hạ tầng phát triển | Docker Compose |

## Kiến trúc

```text
Trình duyệt
  └── React + Vite (localhost:5173)
        ├── HTTP/JSON, JWT ──> FastAPI (localhost:8000)
        └── WebSocket ───────> FastAPI
                                  ├── MongoDB (localhost:27017)
                                  └── Redis (localhost:6379)

Celery worker ────────────────> Redis / MongoDB
```

Frontend gọi API tại cùng hostname với trang web trên cổng `8000` và lưu access token trong `localStorage`. Backend lưu dữ liệu nghiệp vụ trong MongoDB. Docker Compose tạo các volume riêng để giữ dữ liệu MongoDB và Redis khi container được tạo lại.

## Chạy bằng Docker Compose

Cần cài Docker Desktop hoặc Docker Engine có Docker Compose. Chạy các lệnh từ thư mục gốc project.

1. Tạo file `.env` ở thư mục gốc nếu cần các tích hợp ngoài. Ví dụ:

   ```dotenv
   IMGBB_API_KEY=
   FPTAI_API_KEY=
   ESCROW_SYSTEM_ID=
   ADMIN_SYSTEM_ID=
   ```

   `IMGBB_API_KEY` dùng để tải ảnh sản phẩm/khiếu nại và hiện được gọi trong luồng eKYC. Nếu bỏ trống, backend lưu ảnh vào thư mục `backend/uploads` trong môi trường chạy trực tiếp hoặc thư mục `/app/uploads` trong container. `FPTAI_API_KEY` còn được truyền vào container nhưng mã eKYC hiện dùng PaddleOCR/ZXing.

2. Build và khởi động các dịch vụ:

   ```powershell
   docker compose up -d --build
   ```

   Compose khởi chạy MongoDB, Redis, backend, frontend và Celery worker. Build backend có PaddleOCR nên cần tải các gói Python; lần đầu chạy OCR có thể cần tải model.

3. Mở ứng dụng:

   - Giao diện: <http://localhost:5173>
   - Swagger UI: <http://localhost:8000/docs>
   - API root: <http://localhost:8000/>

4. Xem log hoặc dừng ứng dụng:

   ```powershell
   docker compose logs -f backend
   docker compose logs -f frontend
   docker compose down
   ```

   `docker compose down` giữ lại dữ liệu trong volume. Muốn xóa dữ liệu phát triển cùng volume, dùng `docker compose down -v`.

## Chạy riêng frontend và backend

Khởi động MongoDB và Redis trước; có thể dùng Compose chỉ cho hai dịch vụ này:

```powershell
docker compose up -d db redis
```

### Backend

Backend yêu cầu Python 3.11. Cài các thư viện hệ thống OpenCV cần thiết nếu chạy ngoài Docker (Linux thường cần `libGL` và `libglib`). PaddlePaddle/PaddleOCR có yêu cầu tương thích theo nền tảng; Docker là lựa chọn được cấu hình sẵn trong dự án.

```powershell
cd backend
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
$env:MONGODB_URL = "mongodb://localhost:27017/auction_db"
$env:DATABASE_URL = "mongodb://localhost:27017/auction_db"
$env:REDIS_URL = "redis://localhost:6379/0"
python -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

### Frontend

Mở terminal khác:

```powershell
cd frontend
npm ci
npm run dev
```

Sau đó mở <http://localhost:5173>. Frontend mặc định gọi API theo `window.location.hostname` trên cổng `8000`; biến `VITE_API_URL` trong Compose hiện không được client sử dụng.

Các lệnh frontend khác:

```powershell
npm run build
npm run preview
```

## Cấu hình

Backend đọc thiết lập từ biến môi trường thông qua `backend/app/core/config.py` (có hỗ trợ file `.env` trong working directory của backend). Compose truyền các biến sau vào dịch vụ backend:

| Biến | Mục đích | Mặc định/ghi chú |
| --- | --- | --- |
| `MONGODB_URL` | URI MongoDB chính | Compose: `mongodb://db:27017/auction_db` |
| `DATABASE_URL` | URI tương thích/lưu cấu hình | Compose: `mongodb://db:27017/auction_db` |
| `REDIS_URL` | Kết nối Redis/Celery | Compose: `redis://redis:6379/0` |
| `JWT_SECRET_KEY` | Khóa ký JWT | Compose chuyển tiếp từ shell hoặc `.env`; thay giá trị mặc định hiện có trước khi triển khai |
| `JWT_ALGORITHM` | Thuật toán JWT | `HS256` |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | Thời hạn access token | `10080` phút (7 ngày) |
| `IMGBB_API_KEY` | Tải ảnh lên ImgBB | Tùy chọn; nếu thiếu, backend ghi ảnh vào `uploads` |
| `FPTAI_API_KEY` | Biến tương thích còn trong cấu hình | Không được luồng OCR hiện tại sử dụng |
| `ESCROW_SYSTEM_ID` | ID ví/tài khoản hệ thống escrow | Compose truyền biến nếu có trong `.env` |
| `ADMIN_SYSTEM_ID` | ID ví/tài khoản quản trị hệ thống | Compose truyền biến nếu có trong `.env` |
| `ADMIN_BOOTSTRAP_USERNAME` | Username cho Admin đầu tiên | Tùy chọn; chỉ tạo nếu username chưa tồn tại |
| `ADMIN_BOOTSTRAP_PASSWORD` | Mật khẩu Admin đầu tiên | Tùy chọn; bắt buộc tối thiểu 12 ký tự khi bootstrap |
| `ADMIN_BOOTSTRAP_EMAIL` | Email Admin đầu tiên | Bắt buộc cùng các biến bootstrap khác |
| `ADMIN_BOOTSTRAP_PHONE` | Số điện thoại Admin đầu tiên | Bắt buộc cùng các biến bootstrap khác |
| `FRONTEND_URL` | URL giao diện | Mặc định `http://localhost:5173` |
| `GEMINI_API_KEY` | Khóa Gemini backend/worker | Tùy chọn; không đưa vào frontend hoặc Git |
| `GEMINI_MODEL` | Model kiểm duyệt | `gemini-3.5-flash-lite` |
| `GEMINI_FREE_TIER_DATA_CONSENT` | Xác nhận điều khoản dữ liệu Free Tier | `false`; chỉ bật sau khi xem điều khoản và dùng dữ liệu được phép |
| `AI_MODERATION_ENABLED` | Bật tác vụ kiểm duyệt | `true`; thiếu key/consent thì chuyển Admin review |
| `AUTO_APPROVAL_ENABLED` | Tự động duyệt kết quả APPROVE | `false` mặc định |
| `AI_MODERATION_TIMEOUT` | Timeout request Gemini (giây) | `60` |
| `AI_MODERATION_MAX_RETRIES` | Số lần retry tối đa | `3` |
| `AI_DAILY_REQUEST_LIMIT` | Giới hạn nội bộ mỗi ngày | `30`, không phải quota Google |
| `AI_PER_MINUTE_REQUEST_LIMIT` | Giới hạn nội bộ mỗi phút | `5`, dùng chung Redis |

Lưu ý: nếu chưa đặt `JWT_SECRET_KEY`, ứng dụng vẫn dùng giá trị mặc định cũ trong source. Không dùng giá trị đó cho môi trường triển khai.

## Các trang giao diện

| URL | Trang | Mô tả |
| --- | --- | --- |
| `/` | Trang chủ | Trang giới thiệu và các nội dung đấu giá nổi bật |
| `/login` | Đăng nhập/đăng ký | Tạo tài khoản hoặc đăng nhập |
| `/profile` | Hồ sơ | Hồ sơ, trạng thái xác minh, thông tin ví |
| `/ekyc` | eKYC | Tải ảnh CCCD để trích xuất/đăng ký xác minh |
| `/auctions` | Danh sách | Duyệt và lọc phiên đấu giá |
| `/auctions/create` | Tạo phiên | Đăng sản phẩm và thông tin phiên đấu giá |
| `/my-auctions` | Phiên của tôi | Theo dõi moderation, sửa và gửi lại khi cần |
| `/auctions/:id` | Chi tiết | Thông tin sản phẩm, đặt giá, lịch sử và cập nhật trực tiếp |
| `/invoices/:invoice_id/checkout` | Thanh toán | Xem hóa đơn và thực hiện checkout |

## API chính

Các endpoint đầy đủ và schema request/response được công bố tại Swagger UI (`/docs`). Các endpoint yêu cầu đăng nhập nhận `Authorization: Bearer <token>`, trừ khi ghi chú khác.

| Nhóm | Endpoint tiêu biểu | Mô tả |
| --- | --- | --- |
| Health | `GET /` | Thông báo API hoạt động |
| Tài khoản | `POST /auth/register`, `POST /auth/login`, `GET /auth/me` | Đăng ký, lấy JWT, hồ sơ hiện tại |
| Thông báo | `GET /auth/me/notifications`, `POST /auth/notifications/{id}/read` | Danh sách và đánh dấu đã đọc |
| Phiên đấu giá | `GET /auctions`, `GET /auctions/categories`, `GET /auctions/{id}` | Danh sách, danh mục, chi tiết phiên |
| Trả giá | `GET /auctions/{id}/bids`, `POST /auctions/{id}/bid`, `WS /auctions/ws/{id}` | Lịch sử, đặt giá, kết nối trực tiếp |
| Đăng bán | `POST /auctions/create-auction`, `POST /auctions/{id}/cancel` | Tạo hoặc hủy phiên |
| eKYC | `POST /ekyc/verify` | Multipart: `front_image`, `back_image`; có thể gửi `id_card_number` |
| Ví | `POST /wallets/deposit`, `POST /wallets/deposit/request`, `POST /wallets/pin/setup` | Nạp tiền nội bộ và cấu hình PIN |
| Hóa đơn/đơn hàng | `GET /invoices/{id}`, `POST /invoices/{id}/checkout`, `POST /orders/{id}/shipping` | Xem hóa đơn, thanh toán, cập nhật giao hàng |
| Hoàn tất/khiếu nại | `POST /orders/{id}/confirm-receipt`, `POST /orders/{id}/complete`, `POST /orders/{id}/dispute` | Xác nhận nhận hàng, hoàn tất, tạo khiếu nại |
| Lịch sử người dùng | `GET /orders/me/purchases`, `GET /orders/me/sales` | Đơn mua và đơn bán |
| Quản trị | `GET /auth/admin/users`, `GET /admin/disputes`, `PATCH /admin/disputes/{id}/resolve` | Quản lý người dùng và xử lý khiếu nại |

Đăng nhập API dùng form `application/x-www-form-urlencoded` với `username` và `password`, theo chuẩn OAuth2 Password Request Form của FastAPI. Đăng ký dùng JSON.

## Admin Dashboard

Admin console có layout riêng, bảo vệ route frontend bằng `GET /auth/me` và xác nhận `is_admin`; backend cũng xác nhận quyền ADMIN ở mọi endpoint quản trị.

| Trang | Chức năng |
| --- | --- |
| `/admin` | Số liệu database: người dùng, xác minh, vật phẩm, phiên, GMV, phí nền tảng, đơn, khiếu nại; biểu đồ theo ngày và hoạt động gần đây |
| `/admin/moderation` | Hàng chờ Gemini, criteria, quyết định Admin, lịch sử và cài đặt |
| `/admin/users` | Tìm/lọc/phân trang hồ sơ; khóa/mở khóa tài khoản có lý do; thông tin CCCD được che |
| `/admin/categories` | Tạo, sửa, tìm, phân trang và xóa danh mục khi chưa có vật phẩm tham chiếu |
| `/admin/products`, `/admin/auctions`, `/admin/bids` | Xem, tìm, lọc, sắp xếp, phân trang và chi tiết vật phẩm/phiên/lịch sử bid |
| `/admin/orders`, `/admin/invoices` | Theo dõi đơn và hồ sơ thắng giá; xuất CSV trang hiện tại |
| `/admin/wallets`, `/admin/transactions` | Theo dõi số dư và lịch sử tài chính ở chế độ chỉ đọc |
| `/admin/disputes` | Xem hồ sơ; phân xử theo luồng hiện hữu, gồm quy tắc ký quỹ, trạng thái và uy tín |
| `/admin/ekyc` | Rà soát hồ sơ; CCCD che trên danh sách, ảnh chỉ hiển thị trong chi tiết quản trị |
| `/admin/notifications` | Xem thông báo và gửi đến danh sách User ID hoặc tối đa 1.000 tài khoản |
| `/admin/fees`, `/admin/roles`, `/admin/permissions` | Xem cấu hình phí, vai trò và quyền hiện được khai báo |
| `/admin/audit-logs` | Nhật ký chỉ đọc cho thao tác quản trị được audit |

Các thao tác làm thay đổi tiền, lịch sử đặt giá, đơn hàng và phí không được mở dưới dạng CRUD trực tiếp. Phần lớn các mục này là màn hình giám sát chỉ đọc; phân xử khiếu nại gọi logic hiện tại.

### Tạo Admin đầu tiên

Trên cơ sở dữ liệu mới, đặt đủ các biến bootstrap trong file `.env` gốc trước lần khởi động backend đầu tiên. Mật khẩu phải có ít nhất 12 ký tự; không đưa file `.env` lên Git:

```dotenv
JWT_SECRET_KEY=<chuỗi bí mật ngẫu nhiên dài>
ADMIN_BOOTSTRAP_USERNAME=<username riêng>
ADMIN_BOOTSTRAP_PASSWORD=<mật khẩu riêng từ 12 ký tự>
ADMIN_BOOTSTRAP_EMAIL=<email quản trị>
ADMIN_BOOTSTRAP_PHONE=<số điện thoại>
```

Bootstrap chỉ tạo tài khoản nếu username chưa tồn tại; không tự nâng quyền cho tài khoản trùng username. Nếu database đã khởi tạo bởi phiên bản cũ, tài khoản demo `admin` / `admin123` có thể còn tồn tại vì ứng dụng không xóa hoặc đổi dữ liệu sẵn có. Hãy đăng nhập và đổi mật khẩu hoặc vô hiệu hóa tài khoản đó theo quy trình vận hành an toàn trước khi dùng dashboard.

Database cũ cũng có thể còn ví Admin với số dư seed 1.000.000.000 VNĐ; mã mới không tạo số dư này nhưng không tự điều chỉnh dữ liệu đã có. Không coi số dư seed là tiền thật.

Các API quản trị bắt đầu bằng `/admin`. Đọc module dùng `GET /admin/resources/{resource}` với `q`, `status`, `account_status`, `role`, `page`, `page_size`, `sort_by`, `sort_order`. Chi tiết dùng `GET /admin/resources/{resource}/{id}`. Thao tác ghi cụ thể:

- `POST /admin/categories`, `PATCH /admin/categories/{id}`, `DELETE /admin/categories/{id}`
- `PATCH /admin/users/{id}/account-status`
- `POST /admin/disputes/{id}/resolve`
- `POST /admin/notifications`
- `GET /admin/overview?days=30`

`/admin/overview` phân biệt GMV trong khoảng ngày chọn bằng tổng đơn `COMPLETED` với doanh thu nền tảng trong kỳ bằng tổng giao dịch `FEE` ở trạng thái `SUCCESS`. Audit log chỉ ghi các thao tác quản trị được dashboard/API mới thực hiện; không phải nhật ký toàn bộ các thay đổi trong ứng dụng.

## Mô hình dữ liệu

Backend dùng PyMongo với lớp mô hình/truy vấn tương thích phong cách ORM trong `backend/app/models/base.py`; dữ liệu thực tế được lưu trong MongoDB dưới dạng collections. Các nhóm collection chính:

- Tài khoản và phân quyền: `accounts`, `users`, `roles`, `permissions`, `account_roles`, `role_permissions`.
- Danh mục và vật phẩm: `categories`, `products`, `images`.
- Đấu giá: `auctions`, `bids`, `fee_configs`.
- Tài chính: `wallets`, `wallet_transactions`.
- Đơn hàng: `auction_records`, `orders`, `disputes`.
- Thông báo và uy tín: `notifications`, `user_notifications`, `reputation_histories`.

Khi khởi động, `init_db()` tạo index, danh mục, cấu hình phí và vai trò cơ bản. Admin mới chỉ được tạo khi cấu hình đủ biến `ADMIN_BOOTSTRAP_*`; xem [Tạo Admin đầu tiên](#tạo-admin-đầu-tiên). Database cũ có thể còn tài khoản demo `admin` / `admin123` từ phiên bản trước; ứng dụng không tự xóa hoặc thay đổi tài khoản đã có.

## Tác vụ định kỳ và thời gian thực

- Backend khởi chạy APScheduler trong vòng đời FastAPI. Cứ mỗi phút, scheduler quét phiên đến giờ bắt đầu, phiên đã kết thúc và hóa đơn hết hạn.
- WebSocket của phiên đấu giá được mở tại `ws://<host>:8000/auctions/ws/{auction_id}`. Backend cũng sử dụng lớp quản lý kết nối để phát thông báo/biến động phiên.
- Celery dùng Redis làm broker/result backend và xử lý moderation; APScheduler trong `auction_closer.py` quản lý vòng đời đấu giá và quét job moderation bị kẹt.

## Cấu trúc thư mục

```text
.
├── backend/
│   ├── app/
│   │   ├── api/          # Route tài khoản, đấu giá, eKYC, ví, đơn hàng
│   │   ├── core/         # Cấu hình, kết nối MongoDB/Redis, JWT, WebSocket
│   │   ├── models/       # Mô hình collection và enum
│   │   ├── schemas/      # Schema API
│   │   ├── services/     # Đặt giá, ví, eKYC, thông báo, đóng phiên
│   │   └── worker/       # Cấu hình Celery
│   ├── Dockerfile
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── api/          # Axios client và đính kèm JWT
│   │   ├── components/   # Layout, thẻ phiên đấu giá
│   │   ├── pages/        # Các trang React
│   │   └── lib/          # Khởi tạo Firebase client
│   ├── Dockerfile
│   └── package.json
├── docker-compose.yml
├── ADMIN_GUIDE.md
├── CHUONG_3_UNG_DUNG_NOSQL.md
└── EKYC_GUIDE.md
```

## Tài liệu liên quan

- [`ADMIN_GUIDE.md`](ADMIN_GUIDE.md): kiến trúc, route, API, tạo tài khoản quản trị, thao tác và trạng thái kiểm thử của Admin Dashboard.
- [`GEMINI_MODERATION_GUIDE.md`](GEMINI_MODERATION_GUIDE.md): kiến trúc, cấu hình Gemini, queue, API, privacy, free-tier và kiểm thử moderation.
- [`EKYC_GUIDE.md`](EKYC_GUIDE.md): hướng dẫn luồng eKYC và cách chạy OCR; nội dung cần được cập nhật để khớp với mã hiện tại (xem lưu ý bên dưới).
- [`CHUONG_3_UNG_DUNG_NOSQL.md`](CHUONG_3_UNG_DUNG_NOSQL.md): tài liệu chương về ứng dụng NoSQL, truy vấn và thiết kế dữ liệu.

## Giới hạn và lưu ý

- **eKYC và tài liệu đang không đồng nhất:** `EKYC_GUIDE.md` mô tả endpoint chỉ trích xuất để người dùng rà soát, không lưu CCCD và không tự đổi trạng thái xác minh. Tuy nhiên, `backend/app/api/ekyc.py` hiện lưu số CCCD, URL ảnh và chuyển người dùng sang `VERIFIED` khi xử lý thành công. Ảnh được gửi lên ImgBB nếu có API key, nếu không sẽ ghi vào `uploads`; dịch vụ OCR cũng có log nội dung QR/OCR. Cần thống nhất triển khai với chính sách xác minh và bảo vệ dữ liệu trước khi dùng thật.
- **Tiền nạp:** endpoint `/wallets/deposit` cộng tiền trực tiếp vào ví, không tích hợp cổng thanh toán. Đây là luồng phát triển/demo, không phải xác nhận giao dịch ngân hàng.
- **Firebase:** thiết lập PIN cần Firebase ID token và backend service account `firebase-admin.json`. File service account không có sẵn trong repository; cần cấu hình an toàn nếu dùng tính năng này.
- **Cấu hình bảo mật:** thay khóa JWT mặc định, cấu hình CORS theo domain cần dùng, không commit API key hoặc credential Firebase. CORS hiện mở cho mọi origin.
- **eKYC OCR:** OCR/QR chỉ hỗ trợ trích xuất dữ liệu, có thể đọc sai hoặc không đọc được ảnh; bản thân việc đọc được CCCD không xác thực tính thật của giấy tờ.
- **Celery/APScheduler:** moderation chạy bất đồng bộ trong Celery worker; lifecycle đấu giá chạy APScheduler trong backend. Tránh nhiều backend replica nếu chưa có leader lock cho scheduler.
- **Tài liệu NoSQL:** `CHUONG_3_UNG_DUNG_NOSQL.md` có một số ví dụ/kịch bản học thuật không nhất thiết phản ánh schema hoặc cấu hình thực tế của ứng dụng. Tham khảo mã nguồn backend để biết hành vi hiện hành.

