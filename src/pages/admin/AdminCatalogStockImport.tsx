import AdminLayout from "@/components/admin/AdminLayout";
import CatalogStockImport from "@/components/admin/CatalogStockImport";
import SEO from "@/components/SEO";

const AdminCatalogStockImport = () => {
  return (
    <AdminLayout>
      <SEO title="Import danh mục & tồn kho | Kho K9" />
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold">Import danh mục &amp; tồn kho</h1>
          <p className="text-muted-foreground mt-1">
            Mỗi ngày kéo file <strong>TỔNG HỢP TỒN KHO</strong> (MISA). Danh mục
            cập nhật bằng file <strong>Danh sách hàng hóa</strong>: trạng thái
            Đang theo dõi / Ngừng theo dõi, và hỏi cách xử lý mã cũ không khớp.
          </p>
        </div>
        <CatalogStockImport />
      </div>
    </AdminLayout>
  );
};

export default AdminCatalogStockImport;
