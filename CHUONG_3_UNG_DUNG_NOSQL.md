# Chương 3. Ứng dụng NoSQL trên hệ thống đấu giá đồ cổ

## 3.1. Môi trường thực nghiệm

The Curator lưu dữ liệu nghiệp vụ trong MongoDB. Backend dùng PyMongo để truy vấn trực tiếp và cung cấp một lớp mô hình cho các thao tác thường dùng. Trình duyệt nhận lượt đặt giá mới qua WebSocket của FastAPI.

| Thành phần | Cấu hình trong dự án |
| --- | --- |
| Cơ sở dữ liệu | MongoDB 6.0 chạy độc lập, tên cơ sở dữ liệu `auction_db` |
| Backend | Python 3.11, FastAPI, PyMongo |
| Xử lý nền | APScheduler quản lý vòng đời phiên, Celery và Redis xử lý kiểm duyệt |
| Công cụ truy vấn | `mongosh` trong dịch vụ `db` của Docker Compose |

Sau khi [khởi động ứng dụng](README.md#chạy-bằng-docker-compose), chạy lệnh sau từ thư mục gốc để thực hiện các ví dụ JavaScript trong chương này.

```sh
docker compose exec db mongosh auction_db
```

## 3.2. Mô hình dữ liệu và khởi tạo

### 3.2.1. Quan hệ giữa các collection

Một vật phẩm có thể có nhiều ảnh và một phiên có thể có nhiều lượt trả giá. Hệ thống tách ảnh, phiên và lịch sử đặt giá thành các collection riêng. Cách tổ chức này cho phép thêm lượt đặt giá mà không cần mở rộng một mảng trong tài liệu vật phẩm. Khi lập báo cáo trên nhiều collection, cần nối dữ liệu qua các trường tham chiếu.

| Collection | Trường tham chiếu | Ý nghĩa |
| --- | --- | --- |
| `users` | `account_id → accounts._id` | Liên kết hồ sơ với tài khoản đăng nhập |
| `products` | `category_id → categories._id` | Phân loại vật phẩm |
| `images` | `product_id → products._id` | Lưu URL ảnh và cờ ảnh bìa |
| `auctions` | `product_id → products._id`, `user_id → users._id` | Ghi vật phẩm, người bán, giá và khoảng thời gian |
| `bids` | `auction_id → auctions._id`, `user_id → users._id` | Ghi từng lần trả giá |
| `auction_records` | `auction_id → auctions._id`, `user_id → users._id` | Ghi quyền mua, thứ hạng và thời hạn thanh toán |
| `orders` | `auction_record_id → auction_records._id` | Ghi đơn sau khi thanh toán |
| `disputes` | `order_id → orders._id` | Ghi khiếu nại và quyết định của Admin |
| `wallet_transactions` | `source_wallet_id`, `destination_wallet_id` liên kết với `wallets._id` | Ghi biến động tiền và mã tham chiếu |

Các thực thể chính dùng UUID dạng chuỗi. Khi tra cứu theo mã, cần giữ đúng kiểu dữ liệu của `_id`. Ví dụ, `bids.auction_id` và `auctions._id` phải cùng kiểu để phép nối trả về kết quả.

### 3.2.2. Dữ liệu ban đầu và chỉ mục

Khi FastAPI khởi động, [`init_db()`](backend/app/core/database.py) tạo các chỉ mục và bổ sung dữ liệu nền còn thiếu, gồm danh mục, vai trò, cấu hình phí, ví ký quỹ và ví thu phí. Cấu hình phí khởi tạo là 5% phí sàn và 10% phí hủy. Có thể kiểm tra dữ liệu đang dùng bằng truy vấn sau.

```js
db.fee_configs.find(
  { name: { $in: ["PLATFORM_FEE", "CANCELLATION_FEE"] } },
  { _id: 0, name: 1, percentage: 1 }
)
```

Chỉ mục ghép trên `bids` theo `auction_id` tăng dần và `bid_amount` giảm dần hỗ trợ lấy các mức giá cao nhất của một phiên. Chỉ mục duy nhất trên `orders.auction_record_id` ngăn tạo hai đơn cho cùng một biên bản.

## 3.3. Thêm, đọc, cập nhật và xóa dữ liệu

### 3.3.1. Lọc phiên đấu giá

Ví dụ sau lấy tối đa 20 phiên đang hoạt động có giá hiện tại từ 1 đến 10 triệu đồng, ưu tiên phiên kết thúc sớm. Kết quả chỉ gồm mã phiên, mã vật phẩm, giá và thời điểm kết thúc.

```js
db.auctions.find(
  { status: "ACTIVE", current_price: { $gte: 1000000, $lte: 10000000 } },
  { product_id: 1, current_price: 1, end_time: 1 }
).sort({ end_time: 1, _id: 1 }).limit(20)
```

### 3.3.2. Quản lý danh mục

Các thao tác ghi đi qua [API quản trị](backend/app/api/admin.py) để kiểm tra quyền và lưu nhật ký.

| Thao tác | API | Cách xử lý trong MongoDB |
| --- | --- | --- |
| Thêm | `POST /admin/categories` | Kiểm tra tên trùng rồi gọi `insert_one` với mã mới |
| Đọc | `GET /admin/resources/categories` | Lọc và phân trang danh mục |
| Cập nhật | `PATCH /admin/categories/{id}` | Gọi `update_one` với `$set` cho tên và mô tả |
| Xóa | `DELETE /admin/categories/{id}` | Đếm vật phẩm tham chiếu bằng `count_documents`. Nếu có vật phẩm, trả HTTP 409. Nếu không, gọi `delete_one` |

## 3.4. Đặt giá và kiểm soát ghi đồng thời

[Dịch vụ đặt giá](backend/app/services/bidding_service.py) kiểm tra trạng thái phiên, thời hạn, người bán và bước giá. Với giá hiện tại 1.000.000 đ và bước giá 50.000 đ, lượt tiếp theo phải đạt ít nhất 1.050.000 đ. Nếu người mua chưa đặt cọc, hệ thống chuyển tiền từ số dư khả dụng sang số dư đóng băng. Lượt đặt giá hợp lệ được ghi vào `bids`, giá hiện tại được cập nhật trong `auctions` và giao diện nhận sự kiện `new_bid`.

Khi thanh toán, [dịch vụ ví](backend/app/services/wallet_service.py) kiểm tra cả hai loại số dư trong điều kiện cập nhật. Đoạn PyMongo sau minh họa phần trừ tiền trên một tài liệu ví. Các biến `buyer`, `deposit` và `remaining` được xác định trong hàm `execute_full_payment`.

```python
debit = mongo.wallets.update_one(
    {
        "_id": buyer.id,
        "frozen_balance": {"$gte": float(deposit)},
        "available_balance": {"$gte": float(remaining)},
    },
    {"$inc": {
        "frozen_balance": -float(deposit),
        "available_balance": -float(remaining),
    }},
)
```

Với đơn 1.050.000 đ và cọc 200.000 đ, thao tác giảm tiền đóng băng 200.000 đ và số dư khả dụng 850.000 đ. Nếu một trong hai số dư không đủ, điều kiện không khớp và cả hai trường giữ nguyên.

Tính nguyên tử ở đây áp dụng cho một tài liệu. Việc ghi vào ví ký quỹ, sổ giao dịch và đơn hàng diễn ra qua các lệnh riêng. Khi xác nhận nhận hàng hoặc xử lý khiếu nại, [API đơn hàng](backend/app/api/orders.py) dùng `processing_token` để ngăn hai yêu cầu cùng xử lý một đơn. Nếu tiến trình dừng giữa các lần ghi, cần đối soát sổ giao dịch và số dư trước khi tiếp tục.

## 3.5. Thống kê bằng Aggregation Framework

### 3.5.1. Số phiên và mức giá theo trạng thái

```js
db.auctions.aggregate([
  { $group: {
    _id: "$status",
    totalAuctions: { $sum: 1 },
    avgCurrentPrice: { $avg: "$current_price" },
    maxCurrentPrice: { $max: "$current_price" },
    minCurrentPrice: { $min: "$current_price" }
  } },
  { $sort: { totalAuctions: -1, _id: 1 } }
])
```

Giá hiện tại của phiên đang diễn ra còn có thể thay đổi. Để tính giá trị đơn đã hoàn tất, cần dùng số tiền ghi trên đơn hàng.

### 3.5.2. Giá trị đơn hoàn tất theo danh mục

Truy vấn bắt đầu từ đơn `COMPLETED`, lần lượt nối biên bản, phiên và vật phẩm để tìm danh mục. Mỗi bước `$unwind` loại những dòng thiếu bản ghi liên kết. Khi đối soát tổng tiền, cần kiểm tra riêng các dòng thiếu liên kết này.

```js
db.orders.aggregate([
  { $match: { status: "COMPLETED" } },
  { $lookup: { from: "auction_records", localField: "auction_record_id", foreignField: "_id", as: "record" } },
  { $unwind: "$record" },
  { $lookup: { from: "auctions", localField: "record.auction_id", foreignField: "_id", as: "auction" } },
  { $unwind: "$auction" },
  { $lookup: { from: "products", localField: "auction.product_id", foreignField: "_id", as: "product" } },
  { $unwind: "$product" },
  { $group: { _id: "$product.category_id", totalOrders: { $sum: 1 }, gmv: { $sum: "$total_amount" } } },
  { $lookup: { from: "categories", localField: "_id", foreignField: "_id", as: "category" } },
  { $project: { categoryName: { $arrayElemAt: ["$category.name", 0] }, totalOrders: 1, gmv: 1 } },
  { $sort: { gmv: -1, _id: 1 } }
])
```

Chỉ số `gmv` đo tổng giá trị đơn hoàn tất. [Dashboard](ADMIN_GUIDE.md#định-nghĩa-chỉ-số-dashboard) tính doanh thu của sàn từ các giao dịch `FEE` có trạng thái `SUCCESS`.

### 3.5.3. Năm phiên có nhiều lượt đặt giá nhất

Mỗi tài liệu trong `bids` đại diện cho một lượt trả giá. Một người trả giá ba lần được tính là ba lượt. Truy vấn nhóm theo phiên trước khi lấy thông tin vật phẩm.

```js
db.bids.aggregate([
  { $group: { _id: "$auction_id", bidCount: { $sum: 1 } } },
  { $lookup: { from: "auctions", localField: "_id", foreignField: "_id", as: "auction" } },
  { $unwind: "$auction" },
  { $lookup: { from: "products", localField: "auction.product_id", foreignField: "_id", as: "product" } },
  { $unwind: "$product" },
  { $project: { productName: "$product.name", currentPrice: "$auction.current_price", bidCount: 1 } },
  { $sort: { bidCount: -1, _id: 1 } },
  { $limit: 5 }
])
```
