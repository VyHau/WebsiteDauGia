# The Curator — Hướng dẫn Admin Dashboard

Đăng nhập bằng tài khoản có vai trò `ADMIN` và mở [trang quản trị](http://localhost:5173/admin). Nếu chưa có tài khoản, xem [cách khởi tạo](#4-khởi-tạo-tài-khoản-admin).

## 1. Phân quyền

Giao diện kiểm tra `is_admin` qua `GET /auth/me`. [Backend](backend/app/api/dependencies.py) xác thực JWT, kiểm tra trạng thái tài khoản và tra vai trò qua `account_roles` và `roles`. Các trang vai trò và quyền chỉ cho phép xem. Hệ thống chưa áp dụng quyền riêng cho từng chức năng quản trị.

## 2. Các trang quản trị

| Trang | Chức năng |
| --- | --- |
| `/admin` | Xem tổng quan theo khoảng thời gian 7, 30, 90 hoặc 365 ngày |
| `/admin/moderation` | Xem tiêu chí, lịch sử, cấu hình và quyết định kiểm duyệt |
| `/admin/users` | Tìm hồ sơ, lọc theo vai trò hoặc trạng thái, khóa và mở tài khoản |
| `/admin/categories` | Tạo, sửa hoặc xóa danh mục chưa có vật phẩm tham chiếu |
| `/admin/products`, `/admin/auctions`, `/admin/bids` | Tra cứu vật phẩm, phiên và lịch sử trả giá |
| `/admin/orders`, `/admin/invoices` | Xem đơn và biên bản trúng đấu giá, xuất CSV trang hiện tại |
| `/admin/wallets`, `/admin/transactions`, `/admin/fees` | Tra cứu số dư, giao dịch và cấu hình phí |
| `/admin/disputes` | Xem bằng chứng, nhập lý do và xác nhận quyết định |
| `/admin/ekyc` | Rà soát hồ sơ và ảnh CCCD đã lưu |
| `/admin/notifications` | Gửi thông báo cho các tài khoản được chọn |
| `/admin/roles`, `/admin/permissions` | Xem vai trò và quyền |
| `/admin/audit-logs` | Xem nhật ký thao tác quản trị |

Danh sách mặc định hiển thị 20 bản ghi mỗi trang, tối đa 100. Backend giới hạn các trường được phép sắp xếp.

## 3. Admin API

Gửi `Authorization: Bearer <access_token>` của Admin. Xem các trường yêu cầu trong [Swagger UI](http://localhost:8000/docs).

| Method | Endpoint | Mục đích |
| --- | --- | --- |
| `GET` | `/admin/overview?days=30` | Số liệu tổng quan và biểu đồ từ MongoDB |
| `GET` | `/admin/resources/{resource}` | Danh sách có `q`, `status`, `account_status`, `role`, `page`, `page_size`, `sort_by`, `sort_order` |
| `GET` | `/admin/resources/{resource}/{id}` | Chi tiết module |
| `POST` | `/admin/categories` | Tạo danh mục có tên duy nhất |
| `PATCH` | `/admin/categories/{id}` | Cập nhật tên và mô tả, kiểm tra trùng tên |
| `DELETE` | `/admin/categories/{id}` | Xóa nếu chưa có vật phẩm tham chiếu |
| `PATCH` | `/admin/users/{id}/account-status` | Khóa/mở tài khoản với `is_active` và `reason` |
| `POST` | `/admin/disputes/{id}/resolve` | Phân xử khiếu nại với `decision` (`RESOLVED`/`REJECTED`) và `resolution` |
| `POST` | `/admin/notifications` | Gửi thông báo, body gồm `title`, `content` và `user_ids` hoặc `send_to_all` |

### Định nghĩa chỉ số dashboard

| Chỉ số | Cách tính |
| --- | --- |
| Tổng giá trị giao dịch (GMV) | Tổng `orders.total_amount` của đơn `COMPLETED` theo ngày tạo đơn trong kỳ |
| Doanh thu sàn | Tổng `wallet_transactions.amount` của giao dịch `FEE` ở trạng thái `SUCCESS` theo ngày giao dịch trong kỳ |
| Người dùng đã xác minh | Số hồ sơ có `verification_status` là `VERIFIED` |
| Phiên đang diễn ra | Số phiên `ACTIVE` |
| Phiên sắp diễn ra | Số phiên `PENDING` hoặc `SCHEDULED` |
| Phiên đã kết thúc | Số phiên `ENDED`, `FAILED`, `CANCELLED` hoặc `REJECTED` |

Các bản ghi thiếu mốc thời gian có thể vắng trên biểu đồ lịch sử.

## 4. Khởi tạo tài khoản Admin

### Cài đặt mới

Đặt đủ bốn biến `ADMIN_BOOTSTRAP_*` trong `.env` ở thư mục gốc trước khi khởi động backend. Giữ tệp này ngoài Git.

```dotenv
JWT_SECRET_KEY=<secret ngẫu nhiên riêng, tối thiểu 32 bytes entropy>
ADMIN_BOOTSTRAP_USERNAME=<username>
ADMIN_BOOTSTRAP_PASSWORD=<mật khẩu riêng, tối thiểu 12 ký tự>
ADMIN_BOOTSTRAP_EMAIL=<email quản trị>
ADMIN_BOOTSTRAP_PHONE=<số điện thoại>
```

Khởi động các dịch vụ và xem log để kiểm tra cấu hình.

```powershell
docker compose up -d --build
docker compose logs -f backend
```

`init_db()` chỉ tạo Admin khi username chưa có. Cơ chế không đổi role hay mật khẩu của một account trùng tên đã tồn tại. Nếu chỉ đặt một phần biến bootstrap hoặc mật khẩu ngắn hơn 12 ký tự, backend dừng startup với lỗi cấu hình thay vì tạo credential yếu.

### Cơ sở dữ liệu đã tồn tại

Kiểm tra các tài khoản có vai trò `ADMIN`, đổi mật khẩu hoặc vô hiệu hóa tài khoản demo cũ và bảo đảm còn ít nhất một Admin đang hoạt động. Dữ liệu cũ có thể chứa số dư ví mẫu. Hãy đối soát trước khi sử dụng số liệu tài chính.

## 5. Hướng dẫn vận hành

- **Tài khoản.** Khi khóa hoặc mở khóa, nhập lý do. Hệ thống chặn thao tác tự khóa và khóa Admin hoạt động cuối cùng.
- **Kiểm duyệt.** Tại [hàng chờ](http://localhost:5173/admin/moderation), xem ảnh và lịch sử trước khi quyết định. Từ chối hoặc yêu cầu sửa cần có lý do. Xem [hướng dẫn Gemini](GEMINI_MODERATION_GUIDE.md) để cấu hình và chạy lại.
- **Thông báo.** Kiểm tra người nhận và nội dung trước khi gửi. Thông báo được gửi ngay, tối đa 1.000 người mỗi lần. Dashboard chưa hỗ trợ thu hồi.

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

## 6. Nhật ký và dữ liệu nhạy cảm

`admin_audit_logs` lưu người thực hiện, thao tác, đối tượng, thời gian và lý do nếu có. Các thao tác được ghi gồm quản lý danh mục, khóa hoặc mở tài khoản, kiểm duyệt, phân xử khiếu nại và gửi thông báo. Nhật ký này không bao quát thay đổi trực tiếp trong MongoDB.

Dashboard che số CCCD trên danh sách và chỉ hiển thị ảnh ở phần chi tiết eKYC. Đường dẫn ảnh lưu cục bộ vẫn có thể truy cập công khai. Xem [giới hạn của eKYC](EKYC_GUIDE.md#giới-hạn).

## 7. Kiểm thử

[Hướng dẫn chạy kiểm thử](README.md#kiểm-thử) mô tả cách trỏ tới MongoDB thử nghiệm. Để kiểm tra riêng luồng ký quỹ và khiếu nại, chạy lệnh sau trong thư mục `backend/` sau khi đã đặt `TEST_MONGODB_URL`.

```sh
python -m unittest discover -s tests -p 'test_order_disputes.py' -v
```
