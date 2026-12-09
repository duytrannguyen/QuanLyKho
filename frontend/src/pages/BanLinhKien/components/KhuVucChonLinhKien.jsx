import React, { useMemo, useState } from 'react';
import { Search, Plus, Check, AlertTriangle, Package, ChevronDown, ChevronUp, X } from 'lucide-react';
import { formatCurrency } from '../../../utils/dinh_dang';

const QUICK_CATEGORIES = [
  { code: 'ALL', label: 'Tất cả' },
  { code: 'RAM', label: 'RAM' },
  { code: 'SSD', label: 'SSD' },
  { code: 'HDD', label: 'HDD' },
  { code: 'PIN', label: 'Pin' },
  { code: 'MAN', label: 'Màn hình' },
  { code: 'PHIM', label: 'Bàn phím' },
  { code: 'SAC', label: 'Sạc' },
  { code: 'FAN', label: 'Quạt' },
  { code: 'MAIN', label: 'Main' },
  { code: 'KHAC', label: 'Khác' },
];

export default function KhuVucChonLinhKien({
  availableParts,
  cartItems,
  searchTerm,
  setSearchTerm,
  selectedCategory,
  setSelectedCategory,
  isLoadingParts,
  onAddPart,
}) {
  const [isCatalogExpanded, setIsCatalogExpanded] = useState(true);

  const cartQtyMap = useMemo(() => {
    const map = {};
    cartItems.forEach((it) => {
      map[it.sku] = it.quantity;
    });
    return map;
  }, [cartItems]);

  const filteredParts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return availableParts.filter((p) => {
      const matchCat =
        selectedCategory === 'ALL' ||
        (p.category || '').toUpperCase() === selectedCategory;
      const matchQuery =
        !q ||
        (p.name || '').toLowerCase().includes(q) ||
        (p.sku || '').toLowerCase().includes(q) ||
        (p.category || '').toLowerCase().includes(q) ||
        (p.note || '').toLowerCase().includes(q);
      return matchCat && matchQuery;
    });
  }, [availableParts, searchTerm, selectedCategory]);

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && searchTerm.trim()) {
      e.preventDefault();
      const q = searchTerm.trim().toLowerCase();
      const exactSku = availableParts.find((p) => (p.sku || '').toLowerCase() === q);
      if (exactSku) {
        onAddPart(exactSku);
        setSearchTerm('');
      } else if (filteredParts.length === 1) {
        onAddPart(filteredParts[0]);
        setSearchTerm('');
      }
    }
  };

  const categoryCounts = useMemo(() => {
    const counts = { ALL: availableParts.length };
    availableParts.forEach((p) => {
      const c = (p.category || 'KHAC').toUpperCase();
      counts[c] = (counts[c] || 0) + 1;
    });
    return counts;
  }, [availableParts]);

  const showList = isCatalogExpanded || searchTerm.trim().length > 0;
  const displayedParts = filteredParts.slice(0, 24);

  return (
    <div className="card shadow-sm border-0">
      <div className="card-body p-3">
        {/* Hàng 1: Ô tìm kiếm + Nút thu gọn/mở rộng */}
        <div className="d-flex gap-2 align-items-center mb-2">
          <div className="input-group shadow-sm flex-grow-1">
            <span className="input-group-text bg-white border-end-0 text-primary">
              <Search size={18} />
            </span>
            <input
              type="text"
              className="form-control border-start-0 ps-0 bg-white"
              placeholder="Quét mã SKU hoặc tìm tên, thông số (VD: DDR4 8GB, NVMe 512GB, Pin Dell...) — Enter để thêm nhanh"
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                if (!isCatalogExpanded) setIsCatalogExpanded(true);
              }}
              onKeyDown={handleKeyDown}
            />
            {searchTerm && (
              <button
                type="button"
                className="btn btn-light border border-start-0 text-muted px-2"
                onClick={() => setSearchTerm('')}
                title="Xóa từ khóa"
              >
                <X size={16} />
              </button>
            )}
          </div>

          <button
            type="button"
            className="btn btn-light border text-secondary d-flex align-items-center gap-1 flex-shrink-0 px-2 px-md-3"
            onClick={() => setIsCatalogExpanded((prev) => !prev)}
            title={showList ? 'Thu gọn danh sách chọn' : 'Mở danh sách chọn nhanh'}
          >
            <span className="small fw-semibold d-none d-sm-inline">
              {showList ? 'Thu gọn' : `Kho (${availableParts.length})`}
            </span>
            {showList ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>
        </div>

        {/* Hàng 2: Thanh lọc danh mục 1 chạm siêu gọn */}
        <div className="d-flex flex-wrap gap-1 mb-2">
          {QUICK_CATEGORIES.map((cat) => {
            const count = categoryCounts[cat.code] || 0;
            if (cat.code !== 'ALL' && count === 0 && selectedCategory !== cat.code) return null;
            const active = selectedCategory === cat.code;
            return (
              <button
                key={cat.code}
                type="button"
                className={`btn btn-sm rounded-pill py-0 px-2 fw-medium d-inline-flex align-items-center gap-1 ${
                  active ? 'btn-primary' : 'btn-light border text-secondary'
                }`}
                style={{ fontSize: '12px', height: '26px' }}
                onClick={() => {
                  setSelectedCategory(cat.code);
                  setIsCatalogExpanded(true);
                }}
              >
                <span>{cat.label}</span>
                <span className="opacity-75" style={{ fontSize: '11px' }}>
                  ({count})
                </span>
              </button>
            );
          })}
        </div>

        {/* Hàng 3: Danh sách chọn nhanh dạng thẻ siêu gọn (compact 3 cột) */}
        {showList && (
          isLoadingParts ? (
            <div className="text-center py-3 text-muted small">
              <span className="spinner-border spinner-border-sm me-2 text-primary" />
              Đang tải danh sách linh kiện...
            </div>
          ) : displayedParts.length === 0 ? (
            <div className="text-center py-3 bg-light rounded-3 border small text-muted">
              <Package size={20} className="me-1 opacity-50" />
              Không tìm thấy linh kiện phù hợp còn hàng trong kho.
            </div>
          ) : (
            <div className="row g-2 mt-1" style={{ maxHeight: '235px', overflowY: 'auto' }}>
              {displayedParts.map((part) => {
                const inCartQty = cartQtyMap[part.sku] || 0;
                const isMaxed = inCartQty >= part.quantity;
                const isLow = part.quantity <= 5;

                return (
                  <div key={part.sku} className="col-12 col-md-6 col-xl-4">
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => !isMaxed && onAddPart(part)}
                      onKeyDown={(e) => {
                        if ((e.key === 'Enter' || e.key === ' ') && !isMaxed) {
                          e.preventDefault();
                          onAddPart(part);
                        }
                      }}
                      title={part.note || part.name}
                      className={`border rounded-3 px-2 py-2 h-100 d-flex flex-column justify-content-between transition-all ${
                        inCartQty > 0
                          ? 'border-primary bg-primary bg-opacity-10'
                          : 'bg-white border-light-subtle'
                      } ${isMaxed ? 'opacity-50' : ''}`}
                      style={{ cursor: isMaxed ? 'not-allowed' : 'pointer' }}
                    >
                      <div className="d-flex justify-content-between align-items-start gap-1">
                        <div
                          className="fw-semibold text-dark lh-sm text-truncate"
                          style={{ fontSize: '12.5px' }}
                          title={part.name}
                        >
                          {part.name}
                        </div>
                        <span
                          className={`flex-shrink-0 fw-semibold d-inline-flex align-items-center gap-1 ${
                            isLow ? 'text-warning-emphasis' : 'text-success'
                          }`}
                          style={{ fontSize: '11px' }}
                        >
                          {isLow && <AlertTriangle size={11} />}
                          {part.quantity}
                        </span>
                      </div>

                      <div className="d-flex justify-content-between align-items-center mt-1 pt-1 border-top border-secondary border-opacity-10">
                        <div className="d-flex align-items-center gap-1 overflow-hidden">
                          <span className="fw-bold text-primary" style={{ fontSize: '12.5px' }}>
                            {formatCurrency(part.retailPrice || 0)}đ
                          </span>
                          <code className="text-muted text-truncate" style={{ fontSize: '10.5px' }}>
                            {part.sku}
                          </code>
                        </div>

                        <span
                          className={`badge rounded-pill d-inline-flex align-items-center gap-1 ${
                            inCartQty > 0 ? 'bg-primary text-white' : 'bg-light text-primary border'
                          }`}
                          style={{ fontSize: '11px' }}
                        >
                          {inCartQty > 0 ? (
                            <>
                              <Check size={11} /> {inCartQty}
                            </>
                          ) : (
                            <Plus size={12} />
                          )}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        )}
      </div>
    </div>
  );
}
