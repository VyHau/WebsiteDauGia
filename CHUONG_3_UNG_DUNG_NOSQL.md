# CHƯƠNG 3. ỨNG DỤNG NOSQL TRÊN HỆ THỐNG ĐẤU GIÁ ĐỒ CỔ

---

## 3.1. Môi trường cài đặt

Hệ thống sàn đấu giá đồ cổ và di vật nghệ thuật (**The Curator**) được xây dựng trên nền tảng cơ sở dữ liệu NoSQL **MongoDB**, sử dụng cơ chế Replica Set để đảm bảo tính sẵn sàng cao, hỗ trợ giao dịch phân tán (**ACID Multi-document Transactions**) và bắt sự kiện thời gian thực (**Change Streams**). Môi trường thực nghiệm chi tiết được tổng hợp trong Bảng 3.1.

### Bảng 3.1. Môi trường thực nghiệm

| Thành phần | Thông số |
| :--- | :--- |
| **Hệ điều hành** | Windows 11 Pro 64-bit (điền theo máy thực tế) |
| **MongoDB** | 7.x Community, chạy replica set 1 nút (để dùng transaction và Change Streams) |
| **Công cụ quản lý** | MongoDB Compass, mongosh |
| **Backend** | Node.js 20, Express, Mongoose *(hoặc Python 3.11, FastAPI, PyMongo)* |
| **Dữ liệu thử nghiệm** | 1.000 người dùng, 500 sản phẩm, 50.000 lượt đặt giá (điền theo thực tế) |

---

## 3.2. Tạo cơ sở dữ liệu và nhập dữ liệu mẫu

### 3.2.1. Cấu trúc mô hình dữ liệu (Data Modeling)

Hệ thống áp dụng mô hình lai (**Hybrid Model**):
- **Nhúng (Embedding)**: Thông tin phiên đấu giá (`auction`), mảng hình ảnh (`images`), và lịch sử đặt giá gần nhất (`bids`) được nhúng trực tiếp trong document `products` để tối ưu hóa tốc độ đọc với độ trễ tối thiểu (O(1)).
- **Tham chiếu (Referencing)**: `categoryId`, `sellerId`, `userId` được liên kết bằng `ObjectId` để đảm bảo chuẩn hóa dữ liệu tài khoản và danh mục.

```javascript
// Tạo chỉ mục văn bản (Text Index) phục vụ tìm kiếm toàn văn sản phẩm
db.products.createIndex({ "name": "text", "description": "text", "origin": "text" });

// Tạo chỉ mục phức hợp (Compound Index) tối ưu hóa truy vấn lọc và sắp xếp phiên đấu giá
db.products.createIndex({ "auction.status": 1, "categoryId": 1, "auction.endAt": 1 });
db.products.createIndex({ "auction.currentPrice": 1, "auction.endAt": 1 });
```

### 3.2.2. Nhập dữ liệu mẫu khởi tạo

```javascript
// Thêm danh mục mẫu
const catGomSu = new ObjectId();
db.categories.insertOne({
  _id: catGomSu,
  name: "Gốm sứ & Cổ vật Á Đông",
  description: "Gốm sứ men ngọc, lam triều Nguyễn và Minh - Thanh",
  createdAt: new Date()
});

// Thêm sản phẩm cổ vật mẫu kèm thông tin đấu giá nhúng
db.products.insertOne({
  _id: new ObjectId(),
  categoryId: catGomSu,
  name: "Bình gốm men ngọc thời Lý - Thế kỷ XI",
  description: "Hiện vật độc bản men ngọc quý hiếm, hoa văn đắp nổi hoa sen triều Lý.",
  origin: "Thăng Long, Đại Việt",
  condition: "Nguyên bản 98%, có chứng thư giám định di sản",
  auction: {
    status: "running",
    startPrice: NumberDecimal("5000000"),
    currentPrice: NumberDecimal("6800000"),
    stepPrice: NumberDecimal("200000"),
    depositAmount: NumberDecimal("500000"),
    startAt: new Date(Date.now() - 3600000),
    endAt: new Date(Date.now() + 86400000 * 2), // Còn 2 ngày
    bidsCount: 9
  },
  createdAt: new Date()
});
```

---

## 3.3. Các thao tác truy vấn cơ bản (CRUD)

### 3.3.1. Tìm kiếm và lọc sản phẩm

```javascript
// Phiên đang diễn ra, thuộc danh mục gốm sứ, giá từ 1 đến 10 triệu, sắp kết thúc trước
db.products.find({
  "auction.status": "running",
  categoryId: ObjectId("674a1b2c3d4e5f6a7b8c9d0e"),
  "auction.currentPrice": { $gte: NumberDecimal("1000000"), $lte: NumberDecimal("10000000") }
}).sort({ "auction.endAt": 1 }).limit(20)

// Tìm kiếm toàn văn
db.products.find({ $text: { $search: "gốm men ngọc" } })
```

---

### 3.3.2. Cập nhật và xóa

```javascript
// Admin duyệt sản phẩm
db.products.updateOne(
  { _id: ObjectId("674a2c3d4e5f6a7b8c9d0e1f") },
  { $set: { "auction.status": "approved" } }
)

// Khóa tài khoản vi phạm
db.users.updateOne(
  { email: "abc@example.com" },
  { $set: { status: "blocked" } }
)

// Xóa sản phẩm chưa duyệt
db.products.deleteOne(
  { _id: ObjectId("674a2c3d4e5f6a7b8c9d0e1f"), "auction.status": "pending" }
)
```

---

```
+-----------------------------------------------------------------------------------+
|               [CHÈN HÌNH 3.3] Ảnh chụp kết quả câu lệnh find() ở mục 3.3.1         |
+-----------------------------------------------------------------------------------+
```
*Hình 3.3. Kết quả truy vấn lọc sản phẩm trên mongosh*

---

## 3.4. Xử lý đặt giá nguyên tử bằng transaction

Trong hệ thống đấu giá trực tuyến, tính toàn vẹn dữ liệu là yêu cầu tối quan trọng. Khi nhiều người dùng cùng ra giá tại cùng một thời điểm (**Concurrency / Race Condition**), hệ thống cần đảm bảo:
1. Giá mới phải cao hơn giá hiện hành tối thiểu một bước giá.
2. Phiên đấu giá phải đang trong trạng thái mở (`running`) và chưa hết hạn.
3. Số tiền đặt cọc trong ví của người tham gia phải được phong tỏa nguyên tử.
4. Lịch sử đặt giá được ghi nhận chính xác theo thứ tự thời gian.

Mã nguồn xử lý giao dịch nguyên tử (**ACID Transaction**) sử dụng MongoDB Node.js Driver / Mongoose:

```javascript
async function placeBid(productId, bidderId, amount) {
  const session = client.startSession();
  try {
    await session.withTransaction(async () => {
      const now = new Date();
      
      // 1. Kiểm tra điều kiện và cập nhật giá mới nguyên tử bằng findOneAndUpdate
      const res = await products.findOneAndUpdate(
        {
          _id: new ObjectId(productId),
          "auction.status": "running",
          "auction.endAt": { $gt: now },
          "auction.currentPrice": { $lt: NumberDecimal(amount.toString()) }
        },
        {
          $set: {
            "auction.currentPrice": NumberDecimal(amount.toString())
          },
          $inc: {
            "auction.bidsCount": 1
          },
          $push: {
            "auction.bids": {
              bidderId: new ObjectId(bidderId),
              amount: NumberDecimal(amount.toString()),
              createdAt: now
            }
          }
        },
        { session, returnDocument: "after" }
      );

      if (!res) {
        throw new Error("Đặt giá thất bại: Phiên đã kết thúc, không tồn tại hoặc mức giá không hợp lệ.");
      }

      // 2. Khóa số dư ký quỹ (Hold Deposit) trong ví của người đặt giá
      const depositRequired = NumberDecimal("500000"); // Mức cọc yêu cầu của phiên
      const walletRes = await wallets.updateOne(
        {
          userId: new ObjectId(bidderId),
          availableBalance: { $gte: depositRequired }
        },
        {
          $inc: {
            availableBalance: -depositRequired,
            frozenBalance: depositRequired
          }
        },
        { session }
      );

      if (walletRes.matchedCount === 0) {
        throw new Error("Số dư khả dụng trong ví không đủ để tham gia đặt cọc.");
      }

      // 3. Ghi nhận nhật ký biến động số dư giao dịch
      await transactions.insertOne(
        {
          userId: new ObjectId(bidderId),
          productId: new ObjectId(productId),
          type: "HOLD_DEPOSIT",
          amount: depositRequired,
          createdAt: now
        },
        { session }
      );

      console.log(`[Transaction] Đặt giá thành công: Sản phẩm ${productId} đạt mức giá ${amount} VNĐ`);
    });
  } catch (error) {
    console.error("[Transaction Aborted] Giao dịch bị hủy và hoàn tác:", error.message);
    throw error;
  } finally {
    await session.endSession();
  }
}
```

---

```
+-----------------------------------------------------------------------------------+
|       [CHÈN HÌNH 3.4] Ảnh chụp kết quả giao dịch transaction thành công           |
+-----------------------------------------------------------------------------------+
```
*Hình 3.4. Kết quả thực thi giao dịch nguyên tử placeBid trên hệ thống*

---

## 3.5. Thống kê bằng Aggregation Framework

MongoDB **Aggregation Framework** cung cấp pipeline xử lý dữ liệu nhiều tầng (`$match` $\rightarrow$ `$group` $\rightarrow$ `$lookup` $\rightarrow$ `$sort` $\rightarrow$ `$project`) cho phép phân tích số liệu thống kê phức tạp với hiệu năng vượt trội.

### 3.5.1. Thống kê số lượng phiên và giá trị đấu giá theo từng trạng thái

```javascript
// Thống kê tổng số phiên, giá cao nhất, giá trung bình theo trạng thái
db.products.aggregate([
  {
    $group: {
      _id: "$auction.status",
      totalAuctions: { $sum: 1 },
      avgCurrentPrice: { $avg: "$auction.currentPrice" },
      maxCurrentPrice: { $max: "$auction.currentPrice" },
      minCurrentPrice: { $min: "$auction.currentPrice" }
    }
  },
  {
    $project: {
      _id: 0,
      status: "$_id",
      totalAuctions: 1,
      avgCurrentPrice: { $round: ["$avgCurrentPrice", 0] },
      maxCurrentPrice: 1,
      minCurrentPrice: 1
    }
  },
  {
    $sort: { totalAuctions: -1 }
  }
])
```

### 3.5.2. Thống kê doanh thu và số lượng cổ vật theo danh mục ($lookup kết hợp Collections)

```javascript
// Thống kê tổng giá trị đấu giá thành công và số sản phẩm theo từng danh mục
db.products.aggregate([
  // Giai đoạn 1: Lọc các sản phẩm đấu giá thành công
  {
    $match: {
      "auction.status": { $in: ["ended", "completed"] }
    }
  },
  // Giai đoạn 2: Gom nhóm theo categoryId và tính tổng
  {
    $group: {
      _id: "$categoryId",
      productCount: { $sum: 1 },
      totalRevenue: { $sum: "$auction.currentPrice" },
      avgPrice: { $avg: "$auction.currentPrice" }
    }
  },
  // Giai đoạn 3: Kết nối với collection categories để lấy tên danh mục
  {
    $lookup: {
      from: "categories",
      localField: "_id",
      foreignField: "_id",
      as: "categoryDetails"
    }
  },
  {
    $unwind: "$categoryDetails"
  },
  // Giai đoạn 4: Trình bày dữ liệu đầu ra rõ ràng
  {
    $project: {
      _id: 0,
      categoryName: "$categoryDetails.name",
      productCount: 1,
      totalRevenue: { $round: ["$totalRevenue", 0] },
      avgPrice: { $round: ["$avgPrice", 0] }
    }
  },
  {
    $sort: { totalRevenue: -1 }
  }
])
```

### 3.5.3. Top 5 sản phẩm có lượt đấu giá sôi nổi nhất ($sort & $limit)

```javascript
// Tìm top 5 sản phẩm thu hút nhiều lượt đặt giá nhất sàn
db.products.aggregate([
  {
    $match: {
      "auction.bidsCount": { $gt: 0 }
    }
  },
  {
    $project: {
      _id: 1,
      name: 1,
      origin: 1,
      currentPrice: "$auction.currentPrice",
      bidsCount: "$auction.bidsCount",
      status: "$auction.status"
    }
  },
  {
    $sort: { bidsCount: -1, currentPrice: -1 }
  },
  {
    $limit: 5
  }
])
```

---

```
+-----------------------------------------------------------------------------------+
|         [CHÈN HÌNH 3.5] Ảnh chụp kết quả Aggregation Pipeline trên mongosh        |
+-----------------------------------------------------------------------------------+
```
*Hình 3.5. Kết quả thực thi lệnh thống kê Aggregation Framework trên mongosh*
