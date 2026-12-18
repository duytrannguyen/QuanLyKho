import React, { useMemo } from 'react';
import { Search, Plus, Check, AlertTriangle, Package, X, PlusCircle } from 'lucide-react';
import { formatCurrency } from '../../../utils/dinh_dang';

const normalizeText = (str) =>
  String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();

export default function KhuVucChonLinhKien({
  availableParts,
  cartItems,
  searchTerm,
  setSearchTerm,
  selectedCategory,
  isLoadingParts,
  onAddPart,
  onAddCustomPart,
}) {
  const trimmedQuery = searchTerm.trim();
  const hasQuery = trimmedQuery.length > 0;

  const cartQtyMap = useMemo(() => {
    const map = {};
    cartItems.forEach((it) => {
      if (!it.isCustom) {
        map[it.sku] = it.quantity;
      }
    });
    return map;
  }, [cartItems]);

  const filteredParts = useMemo(() => {
    if (!hasQuery) return [];
    const qRaw = trimmedQuery.toLowerCase();
    const qNorm = normalizeText(trimmedQuery);

    return availableParts.filter((p) => {
      const matchCat =
        !selectedCategory ||
        selectedCategory === 'ALL' ||
        (p.category || '').toUpperCase() === selectedCategory;
      if (!matchCat) return false;

      const haystackRaw = `${p.name || ''} ${p.sku || ''} ${p.category || ''} ${p.note || ''}`.toLowerCase();
      if (haystackRaw.includes(qRaw)) return true;
      return normalizeText(haystackRaw).includes(qNorm);
    });
  }, [availableParts, hasQuery, trimmedQuery, selectedCategory]);

  const handleSelectPart = (part) => {
    onAddPart(part);
    setSearchTerm('');
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      setSearchTerm('');
      return;
    }
    if (e.key === 'Enter' && hasQuery) {
      e.preventDefault();
      const q = trimmedQuery.toLowerCase();
      const exactSku = availableParts.find((p) => (p.sku || '').toLowerCase() === q);
      if (exactSku) {
        handleSelectPart(exactSku);
      } else if (filteredParts.length === 1) {
        handleSelectPart(filteredParts[0]);
      } else if (filteredParts.length === 0 && onAddCustomPart) {
        onAddCustomPart(trimmedQuery, selectedCategory);
      }
    }
  };

  const displayedParts = filteredParts.slice(0, 12);

  return (
    <div className="card shadow-sm border-0">
      <div className="card-body p-3">
        {/* Thanh tìm kiếm gọn 1 hàng + nút thêm ngoài kho */}
        <div className="d-flex gap-2 align-items-center">
          <div className="input-group shadow-sm flex-grow-1">
            <span className="input-group-text bg-white border-end-0 text-primary">
              <Search size={18} />
            </span>
            <input
              type="text"
              className="form-control border-start-0 ps-0 bg-white"
              placeholder="Quét mã SKU hoặc nhập tên linh kiện để tìm kiếm (VD: DDR4 8GB, NVMe 512GB, Pin Dell...) — Enter để thêm nhanh"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              onKeyDown={handleKeyDown}
            />
            {searchTerm && (
              <button
                type="button"
                className="btn btn-light border border-start-0 text-muted px-2"
                onClick={() => setSearchTerm('')}
                title="Xóa từ khóa (Esc)"
              >
                <X size={16} />
              </button>
            )}
          </div>

          {onAddCustomPart && (
            <button
              type="button"
              className="btn bg-warning-subtle text-warning-emphasis border border-warning-subtle fw-semibold d-flex align-items-center gap-1.5 flex-shrink-0 px-2.5 px-md-3"
              onClick={() => onAddCustomPart(trimmedQuery, selectedCategory)}
              title="Tự nhập linh kiện ngoài kho vào hóa đơn mà không cần nhập kho"
            >
              <PlusCircle size={16} />
              <span className="small">Ngoài kho</span>
            </button>
          )}
        </div>

        {/* Chỉ hiển thị kết quả khi người dùng nhập từ khóa tìm kiếm */}
        {hasQuery && (
          <div className="mt-2.5 pt-2.5 border-top">
            {isLoadingParts ? (
              <div className="text-center py-3 text-muted small">
                <span className="spinner-border spinner-border-sm me-2 text-primary" />
                Đang tìm trong kho linh kiện...
              </div>
            ) : (
              <>
                {displayedParts.length > 0 ? (
                  <>
                    <div className="d-flex justify-content-between align-items-center mb-1.5 px-1">
                      <span className="text-muted" style={{ fontSize: '11.5px' }}>
                        Tìm thấy <strong className="text-dark">{filteredParts.length}</strong> linh kiện trong kho
                        {filteredParts.length > displayedParts.length ? ` (hiện ${displayedParts.length} kết quả đầu)` : ''}
                      </span>
                      <span className="text-muted" style={{ fontSize: '11px' }}>
                        Bấm để thêm vào giỏ • Esc để đóng
                      </span>
                    </div>

                    <div
                      className="list-group list-group-flush border rounded-3 overflow-hidden"
                      style={{ maxHeight: '260px', overflowY: 'auto' }}
                    >
                      {displayedParts.map((part) => {
                        const inCartQty = cartQtyMap[part.sku] || 0;
                        const isMaxed = inCartQty >= part.quantity;
                        const isLow = part.quantity <= 5;

                        return (
                          <button
                            key={part.sku}
                            type="button"
                            disabled={isMaxed}
                            onClick={() => !isMaxed && handleSelectPart(part)}
                            className={`list-group-item list-group-item-action px-3 py-2 d-flex justify-content-between align-items-center gap-2 text-start ${
                              inCartQty > 0 ? 'bg-primary bg-opacity-10' : ''
                            } ${isMaxed ? 'opacity-50' : ''}`}
                          >
                            <div className="min-w-0 flex-grow-1">
                              <div className="fw-semibold text-dark text-truncate" style={{ fontSize: '13px' }}>
                                {part.name}
                              </div>
                              <div className="d-flex flex-wrap align-items-center gap-1.5 mt-0.5" style={{ fontSize: '11.5px' }}>
                                {part.category && (
                                  <span className="badge bg-light text-secondary border" style={{ fontSize: '10px' }}>
                                    {part.category}
                                  </span>
                                )}
                                <code className="text-muted">{part.sku}</code>
                                <span className={isLow ? 'text-warning-emphasis fw-semibold' : 'text-success fw-medium'}>
                                  {isLow && <AlertTriangle size={11} className="me-0.5 mb-0.5 d-inline" />}
                                  Tồn: {part.quantity}
                                </span>
                              </div>
                            </div>

                            <div className="d-flex align-items-center gap-2 flex-shrink-0">
                              <span className="fw-bold text-primary text-nowrap" style={{ fontSize: '13.5px' }}>
                                {formatCurrency(part.retailPrice || 0)}đ
                              </span>
                              <span
                                className={`badge rounded-pill d-inline-flex align-items-center gap-1 px-2 py-1 ${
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
                          </button>
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <div className="text-center py-2.5 px-3 bg-light rounded-3 border small text-muted mb-2">
                    <Package size={18} className="me-1.5 opacity-50" />
                    Không có linh kiện phù hợp với <strong>"{trimmedQuery}"</strong> trong kho.
                  </div>
                )}

                {/* Gợi ý thêm ngoài kho ngay bên dưới kết quả tìm kiếm */}
                {onAddCustomPart && (
                  <button
                    type="button"
                    className="btn btn-sm w-100 mt-2 bg-warning-subtle text-warning-emphasis border border-warning-subtle rounded-3 py-2 px-3 d-flex justify-content-between align-items-center text-start"
                    onClick={() => onAddCustomPart(trimmedQuery, selectedCategory)}
                  >
                    <div className="d-flex align-items-center gap-2 min-w-0">
                      <PlusCircle size={16} className="flex-shrink-0" />
                      <span className="fw-semibold text-truncate">
                        Thêm linh kiện ngoài kho: "{trimmedQuery}"
                      </span>
                    </div>
                    <span className="badge bg-white text-warning-emphasis border border-warning-subtle flex-shrink-0 ms-2" style={{ fontSize: '10.5px' }}>
                      Không trừ tồn
                    </span>
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
