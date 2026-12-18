# The Curator — Hướng dẫn Admin Dashboard

Tài liệu mô tả dashboard quản trị đang có trong source hiện tại, cách tạo Admin an toàn, quyền hạn của các module và những phần còn bị giới hạn bởi nghiệp vụ/API hiện có.

## 1. Kiến trúc

```text
React/Vite
  /admin/*
    AdminGuard ── GET /auth/me ── xác nhận is_admin
    AdminLayout ── Sidebar, header, route module
    Admin pages ── Axios client + JWT Bearer
          │
          ▼
FastAPI /admin/* ── get_current_admin ── role ADMIN
          │
          ├── MongoDB collections (đọc, tìm kiếm, aggregate, phân trang)
          ├── Domain services hiện có (phân xử khiếu nại, thông báo)
          └── admin_audit_logs (ghi audit thao tác quản trị)
```

Frontend chỉ hỗ trợ điều hướng và trải nghiệm. API backend là nơi xác thực cuối cùng: tất cả endpoint trong namespace `/admin` dùng dependency `get_current_admin`. Backend cũng từ chối token của tài khoản đã bị vô hiệu hóa.

Các file chính:

- `frontend/src/components/admin/AdminGuard.jsx`: kiểm tra đăng nhập và quyền truy cập dashboard.
- `frontend/src/components/admin/AdminLayout.jsx`: sidebar responsive, menu module, header và đăng xuất.
- `frontend/src/pages/admin/AdminDashboard.jsx`: số liệu aggregate và biểu đồ.
- `frontend/src/pages/admin/AdminResourcePage.jsx`: danh sách, lọc, sắp xếp, phân trang, chi tiết và thao tác cho module.
- `frontend/src/api/admin.js`: các lệnh gọi Admin API.
- `backend/app/api/admin.py`: API dashboard, danh sách quản trị, danh mục, trạng thái tài khoản, thông báo và phân xử.
- `backend/app/api/dependencies.py`: xác thực JWT, kiểm tra tài khoản hoạt động và role ADMIN.
- `backend/app/core/database.py`: index, dữ liệu khởi tạo và bootstrap Admin tùy chọn.

## 2. Giao diện và các route

Giao diện dùng màu parchment, mahogany, champagne gold, Inter/Playfair Display và Lucide Icons kế thừa theme Customer. Admin có layout riêng; breakpoint mobile chuyển sidebar thành menu phủ màn hình.

| Route | Tình trạng | Khả năng hiện có |
| --- | --- | --- |
| `/admin` | Đã triển khai | Tổng quan dữ liệu thật, khoảng thời gian 7/30/90/365 ngày, biểu đồ phí và đăng ký, trạng thái phiên, danh mục, bid mới |
| `/admin/moderation` | Đã triển khai | Hàng chờ Gemini, tiêu chí đạt/không đạt/chưa rõ, quyết định Admin, lịch sử và cài đặt |
| `/admin/users` | Đã triển khai | Tìm theo tên/username/email/số điện thoại/CCCD; lọc xác minh, trạng thái tài khoản, role; xem hồ sơ đã che CCCD; khóa/mở khóa có lý do |
| `/admin/categories` | CRUD | Tìm, sắp xếp, phân trang; tạo/sửa; xóa khi chưa được sản phẩm tham chiếu; ghi audit |
| `/admin/products` | Chỉ đọc | Danh sách có thumbnail, danh mục, tình trạng, trạng thái, số ảnh và chi tiết ảnh |
| `/admin/auctions` | Chỉ đọc | Giá, người bán, mốc thời gian, số bid và trạng thái thực tế |
| `/admin/bids` | Chỉ đọc | Bảo toàn lịch sử trả giá; không có sửa/xóa |
| `/admin/orders` | Chỉ đọc | Thông tin đơn, buyer/seller/vật phẩm; xuất CSV trang hiện tại |
| `/admin/invoices` | Chỉ đọc | Hồ sơ người thắng/biên nhận đấu giá; xuất CSV trang hiện tại |
| `/admin/wallets` | Chỉ đọc | Số dư khả dụng/đóng băng; không trả PIN |
| `/admin/transactions` | Chỉ đọc | Sổ giao dịch; không chỉnh sửa số tiền hay xóa lịch sử |
| `/admin/disputes` | Đã triển khai theo domain service | Chi tiết khiếu nại; quyết định mua thắng/bán thắng có bước xác nhận và lý do |
| `/admin/ekyc` | Rà soát chỉ đọc | CCCD che trên bảng; ảnh chỉ mở trong chi tiết Admin |
| `/admin/notifications` | Đã triển khai | Danh sách và gửi ngay đến user IDs chọn hoặc tối đa 1.000 người dùng |
| `/admin/fees` | Chỉ đọc | Cấu hình phí đã lưu; không áp dụng thay đổi hồi tố |
| `/admin/roles` | Chỉ đọc | Vai trò và quyền liên kết hiện có |
| `/admin/permissions` | Chỉ đọc | Permission records hiện có |
| `/admin/audit-logs` | Chỉ đọc | Nhật ký thao tác Admin được hỗ trợ bởi dashboard |

Danh sách được phân trang phía server, mặc định 20 bản ghi/trang, tối đa 100. Lọc trạng thái và tìm kiếm được gửi qua query parameters; sắp xếp chỉ chấp nhận các trường cho phép trong backend. CSV chỉ xuất các dòng đang hiển thị trên trang hiện tại, không xuất toàn bộ dataset.

## 3. Admin API

Tất cả API dưới đây cần `Authorization: Bearer <access_token>` của Admin, trừ khi Swagger yêu cầu khác. Admin role hiện được xác định bằng document `roles.name == "ADMIN"` nối qua `account_roles`.

| Method | Endpoint | Mục đích |
| --- | --- | --- |
| `GET` | `/admin/overview?days=30` | Metrics và chuỗi biểu đồ từ MongoDB |
| `GET` | `/admin/resources/{resource}` | Danh sách có `q`, `status`, `account_status`, `role`, `page`, `page_size`, `sort_by`, `sort_order` |
| `GET` | `/admin/resources/{resource}/{id}` | Chi tiết module |
| `POST` | `/admin/categories` | Tạo danh mục; từ chối tên trùng |
| `PATCH` | `/admin/categories/{id}` | Cập nhật tên/mô tả; từ chối tên trùng |
| `DELETE` | `/admin/categories/{id}` | Xóa nếu chưa có vật phẩm tham chiếu |
| `PATCH` | `/admin/users/{id}/account-status` | Khóa/mở tài khoản với `is_active` và `reason` |
| `POST` | `/admin/disputes/{id}/resolve` | Gọi logic phân xử hiện có, body gồm `decision` (`RESOLVED`/`REJECTED`) và `resolution` |
| `POST` | `/admin/notifications` | Gửi thông báo, body gồm `title`, `content` và `user_ids` hoặc `send_to_all` |

Các resource đọc: `users`, `categories`, `products`, `auctions`, `bids`, `invoices`, `orders`, `wallets`, `transactions`, `disputes`, `ekyc`, `notifications`, `fees`, `roles`, `permissions`, `audit-logs`.

### Định nghĩa chỉ số dashboard

- **GMV / giá trị giao dịch thành công:** tổng `orders.total_amount` ở trạng thái `COMPLETED`, phát sinh trong khoảng ngày đã chọn.
- **Doanh thu nền tảng:** tổng `wallet_transactions.amount` ở loại `FEE`, trạng thái `SUCCESS`, phát sinh trong khoảng ngày đã chọn.
- **Người dùng xác minh:** `users.verification_status == VERIFIED`.
- **Phiên đang diễn ra:** `auctions.status == ACTIVE`.
- **Phiên sắp diễn ra:** trạng thái `PENDING` hoặc `SCHEDULED`.
- **Phiên kết thúc:** trạng thái `ENDED`, `FAILED`, `CANCELLED` hoặc `REJECTED`.
- Chuỗi doanh thu/người dùng mới và hoạt động gần đây dùng các timestamp hiện có; bản ghi cũ không có `created_at` sẽ không xuất hiện trong chuỗi lịch sử.

## 4. Khởi tạo tài khoản Admin

### Cài đặt mới

Tạo `.env` tại thư mục gốc, không commit file này. Các biến bootstrap phải được đặt đầy đủ trước lần backend khởi tạo database đầu tiên:

```dotenv
JWT_SECRET_KEY=<secret ngẫu nhiên riêng, tối thiểu 32 bytes entropy>
ADMIN_BOOTSTRAP_USERNAME=<username>
ADMIN_BOOTSTRAP_PASSWORD=<mật khẩu riêng, tối thiểu 12 ký tự>
ADMIN_BOOTSTRAP_EMAIL=<email quản trị>
ADMIN_BOOTSTRAP_PHONE=<số điện thoại>
```

Sau đó chạy:

```powershell
docker compose up -d --build
docker compose logs -f backend
```

`init_db()` chỉ tạo Admin khi username chưa có. Cơ chế không đổi role hay mật khẩu của một account trùng tên đã tồn tại. Nếu chỉ đặt một phần biến bootstrap hoặc mật khẩu ngắn hơn 12 ký tự, backend dừng startup với lỗi cấu hình thay vì tạo credential yếu.

### Database đã tồn tại

Các phiên bản cũ tự tạo tài khoản demo `admin` / `admin123`. Mã mới không tạo lại, xóa, hoặc tự đổi tài khoản này để tránh sửa dữ liệu hiện có. Trước khi cấp quyền truy cập dashboard trên database cũ:

1. Xác định các tài khoản có role `ADMIN` trong `accounts`, `roles`, `account_roles`.
2. Đổi mật khẩu tài khoản demo qua quy trình nội bộ an toàn hoặc vô hiệu hóa account cũ.
3. Kiểm tra còn ít nhất một Admin hoạt động.
4. Đăng nhập Admin mới và kiểm tra `/auth/me` trả về `is_admin: true`.

Phiên bản cũ còn tạo ví Admin với số dư seed 1.000.000.000 VNĐ. Mã mới không tạo số dư này, nhưng không tự điều chỉnh database cũ; xác minh, khóa và xử lý số dư seed cũ theo quy trình vận hành trước khi coi dữ liệu tài chính là thật.

Không cung cấp API tự gán role trong dashboard hiện tại. Việc cấp role trên database cũ cần được thực hiện bởi người vận hành có quyền database, ghi nhận change ticket/audit bên ngoài ứng dụng và kiểm tra không tự nâng quyền trái phép.

## 5. Hướng dẫn vận hành

1. Đăng nhập bằng một tài khoản có role `ADMIN`.
2. Mở <http://localhost:5173/admin>.
3. Dùng menu trái để chọn module; trên mobile, mở menu bằng nút hamburger.
4. Dùng ô tìm kiếm, filter và tiêu đề cột để thu hẹp/sắp xếp dữ liệu. Chuyển trang bằng các nút cuối bảng.
5. Chọn biểu tượng mắt để xem chi tiết. Với eKYC, chỉ người có quyền ADMIN mới nhận link ảnh từ API chi tiết; CCCD được che ở danh sách.
6. Với danh mục, tạo/sửa/xóa theo kiểm tra quan hệ vật phẩm.
7. Với tài khoản, khóa/mở yêu cầu lý do. Không thể tự khóa và không thể khóa Admin hoạt động cuối cùng.
8. Với khiếu nại, đọc nội dung/bằng chứng, chọn một trong hai kết quả hiện có, ghi lý do và xác nhận. Quyết định có thể cập nhật order, dispute, ví ký quỹ và điểm uy tín; không thể hoàn tác từ dashboard.
9. Với thông báo, chọn toàn bộ (tối đa 1.000 người dùng) hoặc dán User IDs, xác nhận tiêu đề/nội dung rồi gửi. Đây là thao tác gửi ngay, không có bản nháp/thu hồi.
10. Xuất CSV ở đơn hàng/hóa đơn chỉ tạo file từ trang hiện tại.

Đăng xuất xóa JWT khỏi `localStorage`. Các lỗi 401/403 được xử lý bởi API; customer không thể vượt authorization chỉ bằng cách mở route frontend.

### Xử lý khiếu nại đơn hàng

Người mua chọn **Đã nhận hàng** hoặc **Khiếu nại** tại `/profile` khi đơn đang giao. Sau khi xác nhận nhận hàng, người mua chỉ còn có thể đánh giá. Nếu có khiếu nại, admin mở `/admin/disputes?status=PENDING`, kiểm tra mã đơn, số tiền, mô tả và ảnh bằng chứng nếu có. Nhập lý do ít nhất 3 ký tự, chọn kết quả và xác nhận. Hai bên xem được lý do trong hồ sơ và thông báo.

| Thao tác | Trạng thái đơn | Kết quả đối với tiền ký quỹ |
| --- | --- | --- |
| Người mua xác nhận nhận hàng | `COMPLETED` | Trả người bán sau khi trừ phí theo tỷ lệ của phiên, chuyển phí vào ví sàn |
| Người mua gửi khiếu nại | `DISPUTED` | Giữ toàn bộ tiền chờ admin xử lý |
| Admin từ chối (`REJECTED`) | `COMPLETED` | Giải ngân như khi người mua xác nhận nhận hàng |
| Admin chấp nhận (`RESOLVED`) | `REFUNDED` | Hoàn toàn bộ giá trị đơn, bao gồm tiền cọc, vào ví người mua. Không thu phí sàn |

Khi admin từ chối khiếu nại, người mua giữ nguyên điểm uy tín. Khi admin chấp nhận khiếu nại, người bán bị trừ 30 điểm uy tín, với mức điểm thấp nhất là 0.

Trong sổ giao dịch, tìm `pay_escrow_<mã biên bản>` để đối chiếu khoản đã thu. Tìm mã đơn để xem giao dịch mới loại `REFUND` hoặc `TRANSFER` và `FEE` nếu có phí. Đơn cũ ở trạng thái `RECEIVED` vẫn có thể được giải ngân khi đánh giá nếu chưa có giao dịch chuyển tiền.

MongoDB độc lập chỉ đảm bảo cập nhật từng tài liệu. Khi tiến trình bị ngắt giữa các lần ghi, đơn hoặc biên bản có thể còn `processing_token`. Cần đối chiếu các ví, lịch sử giao dịch và trạng thái hồ sơ trước khi xử lý tiếp.

## 6. Audit log và dữ liệu nhạy cảm

Thao tác tạo/sửa/xóa danh mục, khóa/mở tài khoản, xử lý khiếu nại và gửi thông báo ghi vào `admin_audit_logs` với actor, action, đối tượng, thời gian và lý do khi có. Collection có index theo thời gian và đối tượng. Dashboard không có endpoint sửa/xóa audit log.

Password hash, PIN và token bị loại khỏi object serialization. CCCD được che còn 4 số cuối trong danh sách và profile tổng quát. API eKYC chi tiết vẫn trả URL ảnh cho Admin; URL ảnh local `/uploads` được backend mount public từ ứng dụng Customer hiện tại, nên kiểm soát truy cập file chưa đạt yêu cầu riêng tư nghiêm ngặt. Không export hồ sơ eKYC hoặc CCCD.

Audit log mới chưa bao quát mọi thao tác trong Customer API hoặc thay đổi trực tiếp ngoài ứng dụng; đây chưa phải immutable audit pipeline/append-only external log.

## 7. Giới hạn hiện tại

- Role check hiện chỉ phân biệt `ADMIN`; `permissions` chưa được kiểm tra theo từng route/module. Trang roles/permissions chỉ đọc để tránh đưa vào vận hành một RBAC chưa hoàn thiện.
- Chưa có API nghiệp vụ an toàn để sửa/ẩn vật phẩm hoặc hủy phiên với đầy đủ quy tắc đặt cọc. Các trang này hiện chỉ đọc.
- Không có tích hợp thanh toán thật; endpoint nạp tiền Customer hiện cộng số dư trực tiếp và không được dashboard dùng làm công cụ nạp tiền.
- Ví, giao dịch, bid, invoice/order và fee config không hỗ trợ sửa/xóa từ dashboard.
- eKYC hiện chưa có trạng thái review riêng hoặc quy trình Admin approve/reject. API cũ tự chuyển `VERIFIED` sau khi trích xuất số CCCD và lưu ảnh/CCCD, trái mô tả trong `EKYC_GUIDE.md`; OCR/QR không xác minh được tính thật của giấy tờ. Dashboard chỉ rà soát dữ liệu đã lưu, không quyết định trạng thái eKYC.
- Thông báo gửi đồng bộ theo từng user, giới hạn 1.000 người nhận/lần; chưa có draft, lịch gửi, retry queue hay delivery status.
- Dashboard aggregate thực thi truy vấn MongoDB trực tiếp; dữ liệu lớn có thể cần thêm index hoặc pipeline tối ưu. Một số dữ liệu lịch sử thiếu timestamp nên biểu đồ không thể phục dựng.
- APScheduler vẫn chạy trong backend; Celery worker xử lý moderation và APScheduler quét job kiểm duyệt bị kẹt. Chỉ chạy một backend replica hoặc cấu hình leader lock để tránh scheduler trùng lặp.

## 8. Kiểm tra và nghiệm thu

### Kiểm thử đơn hàng và khiếu nại

Từ thư mục `backend`, chạy lệnh sau với MongoDB thử nghiệm. Mỗi ca tạo một database tạm tên ngẫu nhiên và xóa database đó khi kết thúc. Nếu thiếu `TEST_MONGODB_URL`, bộ kiểm thử tích hợp được bỏ qua.

```sh
TEST_MONGODB_URL=mongodb://localhost:27017 python -m unittest discover -s tests -p 'test_order_disputes.py' -v
```

### Kiểm duyệt phiên đấu giá Gemini

Admin dùng `/admin/moderation` để theo dõi queue, xem từng ảnh và tiêu chí Gemini (đạt/không đạt/chưa xác định), xem history, chạy lại khi ảnh còn hạn, hoặc phê duyệt/từ chối/yêu cầu sửa. Lý do bắt buộc với từ chối và yêu cầu sửa; quyết định được ghi trong `admin_audit_logs` và notification gửi người đăng. API được bảo vệ bằng `get_current_admin`.

Thiết lập key trong `.env` ở thư mục gốc. UI không hiển thị giá trị key. Gemini Free Tier có điều khoản sử dụng dữ liệu; setting consent mặc định false và chỉ bật sau khi rà soát điều khoản, dùng dữ liệu demo được phép. Auto approval mặc định tắt; lỗi AI luôn chuyển chờ Admin. Chi tiết vận hành nằm trong [`GEMINI_MODERATION_GUIDE.md`](GEMINI_MODERATION_GUIDE.md).

Chỉ auction có moderation `AUTO_APPROVED` hoặc `APPROVED` (cùng auction cũ chưa có trường này) được công khai. Scheduler giữ auction chưa duyệt ở trạng thái chờ. Auction đã quá giờ cần người bán xác nhận lịch mới sau khi được duyệt.

### Kiểm thử moderation

Khi có Python 3.11 và dependencies cài sẵn, chạy:

```powershell
cd backend
python -m unittest discover -s tests -v
```

Mock tests kiểm tra schema/decision fail-closed. Kết nối thật chưa được kiểm thử cho tới khi API key Free Tier và consent hợp lệ được cấu hình. Không bật Auto Approval trước khi kiểm tra thủ công các trường hợp APPROVE, REVIEW, NEEDS_REVISION và lỗi/quota.

Các lệnh đã chạy trong workspace:

| Kiểm tra | Kết quả |
| --- | --- |
| `npm ci` | Thành công, cài dependencies từ lockfile |
| `npm --prefix frontend run build` | Thành công; Vite build production hoàn tất. Có cảnh báo dữ liệu Browserslist cũ và bundle JS lớn hơn 500 kB |
| `docker compose config --quiet` | Thành công; Compose hợp lệ. Có cảnh báo biến tích hợp tùy chọn chưa đặt và Docker client không đọc được user config |
| `git diff --check` | Thành công, không có lỗi whitespace |
| Backend unittest / Python compile | Chưa chạy được: máy hiện không có Python interpreter cài đặt; lệnh gọi alias Windows Store báo “Python was not found” |
| Docker image/startup/API e2e | Chưa chạy: Docker CLI có nhưng Docker Engine pipe không tồn tại |
| Browser responsive/console | Chưa kiểm tra trực quan trong trình duyệt |

Backend tests được bổ sung trong `backend/tests/test_admin_api_helpers.py`. Khi có Python 3.11 và cài `backend/requirements.txt`, chạy:

```powershell
cd backend
python -m unittest discover -s tests -v
```

Kết quả build frontend và Compose config không thay thế kiểm tra endpoint với MongoDB, RBAC end-to-end, dispute transaction, WebSocket hoặc responsive trên browser.

