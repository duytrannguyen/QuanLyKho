import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, Check, Lock, Trash2, History, Edit3 } from 'lucide-react';
import { apiTonKho, apiMayMoc, apiCatalog } from '../../api';
import { formatCurrency, parseCurrency, formatDate, getTodayDateString, formatConfigDisplayName, isExternalWarranty, getExternalWarrantyMatch } from '../../utils/dinh_dang';
import { useToast } from '../../contexts/notification/NguCanhThongBao';
import { useAuth } from '../../contexts/NguCanhXacThuc';
import { formatCycleState, INTAKE_TYPE_MAP, CYCLE_STATE_MAP } from '../../constants/trangThai';
import ModalSoXuatKhac from './ModalSoXuatKhac';
import ModalSuaCauHinhVaGia from './ModalSuaCauHinhVaGia';

const DEFAULT_RAM_OPTIONS = ['4GB', '8GB', '12GB', '16GB', '18GB', '20GB', '24GB', '32GB', '36GB', '48GB', '64GB'];
const DEFAULT_SSD_OPTIONS = ['128GB', '256GB', '512GB', '1TB', '2TB'];
const SEGMENT_LABEL_MAP = {
  OFFICE: 'Văn phòng (Office)',
  GAMING: 'Gaming',
  WORKSTATION: 'Máy trạm (Workstation)',
  MACBOOK: 'MacBook'
};

function normalizeRamValue(raw) {
  const trimmed = (raw || '').trim();
  if (/^\d+$/.test(trimmed)) return `${trimmed}GB`;
  return trimmed;
}

const getGroupKey = (item) => {
  if (!item) return null;
  if (item.config?.configId) return `CFG:${item.config.configId}`;
  if (item.config?.id != null) return `CFG_ID:${item.config.id}`;
  if (item.variant?.variantId) return `VAR:${item.variant.variantId}`;
  if (item.variant?.id != null) return `VAR_ID:${item.variant.id}`;
  return null;
};

export default function TrangTimKiemTonKho() {
  const { showToast, confirm } = useToast();
  const { hasPermission, requirePermission } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const canUpdateMachine = hasPermission('MACHINE_UPDATE') || hasPermission('IMPORT_MACHINE');
  const canExportOther = hasPermission('MACHINE_EXPORT_OTHER');
  const canDeleteMachine = hasPermission('MACHINE_DELETE');

  const initialQuery = searchParams.get('q') || '';
  const [query, setQuery] = useState(initialQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery);
  const [brand, setBrand] = useState(() => searchParams.get('brand') || 'Tất cả');
  const [status, setStatus] = useState(() => searchParams.get('status') || 'Tất cả');
  const [segment, setSegment] = useState(() => searchParams.get('segment') || 'Tất cả');
  const [results, setResults] = useState([]);
  const [pageInfo, setPageInfo] = useState({ number: 0, totalPages: 0, totalElements: 0 });
  const [page, setPage] = useState(() => {
    const p = parseInt(searchParams.get('page'), 10);
    return !isNaN(p) && p >= 0 ? p : 0;
  });
  const [activeVariant, setActiveVariant] = useState(null);
  const [expandedRow, setExpandedRow] = useState(null);
  const [innerPage, setInnerPage] = useState(0);
  const [activeModal, setActiveModal] = useState({ type: null, payload: null });
  const [modalForm, setModalForm] = useState({ price: '', reason: '', reference: '' });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [showExportHistory, setShowExportHistory] = useState(false);
  const [bulkEditVariant, setBulkEditVariant] = useState(null);

  // Refs lưu vị trí hiện tại để khôi phục chính xác sau mọi thao tác cập nhật/xóa/xuất
  const activeVariantRef = useRef(null);
  const resultsRef = useRef([]);
  const innerPageRef = useRef(0);
  const expandedRowRef = useRef(null);
  const initialGroupParamRef = useRef(searchParams.get('group') || null);

  useEffect(() => { activeVariantRef.current = activeVariant; }, [activeVariant]);
  useEffect(() => { resultsRef.current = results; }, [results]);
  useEffect(() => { innerPageRef.current = innerPage; }, [innerPage]);
  useEffect(() => { expandedRowRef.current = expandedRow; }, [expandedRow]);

  const [filterOptions, setFilterOptions] = useState({
    brands: [],
    segments: [],
    productLines: [],
    models: [],
    cpus: [],
    gpus: [],
    screenSizes: [],
    rams: DEFAULT_RAM_OPTIONS,
    ssds: DEFAULT_SSD_OPTIONS
  });

  const getDisplayName = (variant) => {
    return formatConfigDisplayName(variant?.variantName, variant?.touchFlag, {
      screenSize: variant?.screenSize
    }) || 'Không xác định';
  };

  const getGroupDisplayName = (group) => {
    return formatConfigDisplayName(
      group?.config?.displayName || group?.variant?.variantName,
      group?.variant?.touchFlag,
      {
        screenSize: group?.variant?.screenSize,
        ram: group?.config?.ramCode,
        ssd: group?.config?.ssdCode
      }
    ) || 'Không xác định';
  };

  const loadFilterOptions = useCallback(() => {
    // Load dynamic filters & catalog suggestions
    apiTonKho.getFilters().then(res => {
      setFilterOptions(prev => ({
        ...prev,
        brands: res.data?.brands || [],
        segments: res.data?.segments || [],
        productLines: res.data?.productLines || [],
        cpus: res.data?.cpus || [],
        gpus: res.data?.gpus || [],
        screenSizes: res.data?.screenSizes || []
      }));
    }).catch(console.error);

    Promise.all([
      apiCatalog.getModelLines().catch(() => ({ data: [] })),
      apiCatalog.getPlatforms().catch(() => ({ data: [] })),
      apiCatalog.getConfigs().catch(() => ({ data: [] }))
    ]).then(([linesRes, platformsRes, configsRes]) => {
      const catalogRams = (configsRes.data || [])
        .map(c => c.ramCode && c.ramCode.trim())
        .filter(r => r && r !== '-' && r.toLowerCase() !== 'chưa rõ');
      const catalogSsds = (configsRes.data || [])
        .map(c => c.ssdCode && c.ssdCode.trim())
        .filter(s => s && s !== '-' && s.toLowerCase() !== 'chưa rõ');
      setFilterOptions(prev => ({
        ...prev,
        productLines: linesRes.data?.map(l => l.modelLineName) || prev.productLines,
        models: platformsRes.data?.map(p => p.displayName) || [],
        rams: [...new Set([...DEFAULT_RAM_OPTIONS, ...catalogRams])],
        ssds: [...new Set([...DEFAULT_SSD_OPTIONS, '4TB', ...catalogSsds])]
      }));
    });
  }, []);

  useEffect(() => {
    loadFilterOptions();
  }, [loadFilterOptions]);

  const hasActiveCriteria =
    debouncedQuery.trim().length > 0 ||
    brand !== 'Tất cả' ||
    status !== 'Tất cả' ||
    segment !== 'Tất cả';

  // Đồng bộ trạng thái tìm kiếm, bộ lọc, trang và nhóm đang chọn lên URL (replace để không làm bẩn history)
  useEffect(() => {
    const nextParams = new URLSearchParams();
    if (debouncedQuery.trim()) nextParams.set('q', debouncedQuery.trim());
    if (brand && brand !== 'Tất cả') nextParams.set('brand', brand);
    if (segment && segment !== 'Tất cả') nextParams.set('segment', segment);
    if (status && status !== 'Tất cả') nextParams.set('status', status);
    if (hasActiveCriteria && page > 0) nextParams.set('page', String(page));
    const currentKey = hasActiveCriteria ? getGroupKey(activeVariant) : null;
    if (currentKey) nextParams.set('group', currentKey);
    setSearchParams(nextParams, { replace: true });
  }, [hasActiveCriteria, debouncedQuery, brand, segment, status, page, activeVariant, setSearchParams]);

  const fetchInventory = useCallback(async ({ preservePosition = false, focusSerial = null, overrideQuery = null } = {}) => {
    const effectiveQuery = overrideQuery !== null ? overrideQuery : debouncedQuery;
    const effectiveHasCriteria =
      effectiveQuery.trim().length > 0 ||
      brand !== 'Tất cả' ||
      status !== 'Tất cả' ||
      segment !== 'Tất cả';

    if (!effectiveHasCriteria) {
      setResults([]);
      setPageInfo({ number: 0, totalPages: 0, totalElements: 0 });
      setActiveVariant(null);
      setInnerPage(0);
      setExpandedRow(null);
      setIsSearching(false);
      return;
    }

    const savedScrollY = typeof window !== 'undefined' ? window.scrollY : 0;
    const prevGroupKey = getGroupKey(activeVariantRef.current) || initialGroupParamRef.current;
    const prevGroupIndex = prevGroupKey
      ? resultsRef.current.findIndex(item => getGroupKey(item) === prevGroupKey)
      : -1;
    const prevInnerPage = innerPageRef.current;
    const prevExpandedRow = focusSerial || expandedRowRef.current;

    if (!preservePosition || resultsRef.current.length === 0) {
      setIsSearching(true);
    }

    try {
      const res = await apiTonKho.search({ query: effectiveQuery, brand, status, segment, page, size: 10 });
      if (res.data && res.data.content) {
        const content = res.data.content;

        // Nếu xóa/xuất hết máy ở trang cuối cùng (page > 0), tự lùi về trang liền trước thay vì rơi vào trang rỗng
        if (content.length === 0 && res.data.totalPages > 0 && page >= res.data.totalPages) {
          setPage(Math.max(0, res.data.totalPages - 1));
          return;
        }

        setResults(content);
        setPageInfo({
          number: res.data.number,
          totalPages: res.data.totalPages,
          totalElements: res.data.totalElements
        });

        if (content.length > 0) {
          // Nếu vừa sửa cấu hình hoặc đổi Serial cho máy, ưu tiên tìm nhóm đang chứa Serial đó
          const groupByFocusedSerial = focusSerial
            ? content.find(item =>
                (item.machines || []).some(m => m.serial && m.serial.toUpperCase() === focusSerial.toUpperCase())
              )
            : null;
          const matchedGroup =
            groupByFocusedSerial ||
            (prevGroupKey ? content.find(item => getGroupKey(item) === prevGroupKey) : null);
          initialGroupParamRef.current = null;

          if (matchedGroup) {
            setActiveVariant(matchedGroup);
            const machinesList = matchedGroup.machines || [];
            const maxInnerPage = Math.max(0, Math.ceil(machinesList.length / 5) - 1);
            if (focusSerial) {
              const targetIdx = machinesList.findIndex(
                m => m.serial && m.serial.toUpperCase() === focusSerial.toUpperCase()
              );
              if (targetIdx >= 0) {
                setInnerPage(Math.floor(targetIdx / 5));
              } else {
                setInnerPage(Math.min(prevInnerPage, maxInnerPage));
              }
            } else {
              setInnerPage(Math.min(prevInnerPage, maxInnerPage));
            }

            if (preservePosition && prevExpandedRow) {
              const foundMachine = machinesList.find(
                m => m.serial && m.serial.toUpperCase() === prevExpandedRow.toUpperCase()
              );
              setExpandedRow(foundMachine ? foundMachine.serial : null);
            } else if (!preservePosition && prevExpandedRow) {
              const foundMachine = machinesList.find(
                m => m.serial && m.serial.toUpperCase() === prevExpandedRow.toUpperCase()
              );
              if (!foundMachine) setExpandedRow(null);
            }
          } else {
            // Nhóm cũ không còn trên trang này -> giữ vị trí lân cận nhất nếu đang thao tác, ngược lại chọn nhóm đầu
            const fallbackIndex = preservePosition && prevGroupIndex >= 0
              ? Math.min(prevGroupIndex, content.length - 1)
              : 0;
            setActiveVariant(content[fallbackIndex]);
            setInnerPage(0);
            setExpandedRow(null);
          }
        } else {
          setActiveVariant(null);
          setInnerPage(0);
          setExpandedRow(null);
        }

        if (preservePosition && typeof window !== 'undefined') {
          requestAnimationFrame(() => {
            window.scrollTo({ top: savedScrollY, behavior: 'instant' });
          });
        }
      } else {
        setResults(res.data || []);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsSearching(false);
    }
  }, [debouncedQuery, brand, status, segment, page]);

  // Chỉ debounce và đưa về trang 0 khi người dùng thực sự gõ thay đổi từ khóa tìm kiếm (300ms)
  useEffect(() => {
    if (query === debouncedQuery) return;
    const timer = setTimeout(() => {
      setDebouncedQuery(query);
      setPage(0);
    }, 300);
    return () => clearTimeout(timer);
  }, [query, debouncedQuery]);

  // Tải danh sách khi bộ lọc tìm kiếm hoặc trang thay đổi (vẫn giữ nhóm nếu nhóm đó còn trong kết quả)
  useEffect(() => {
    fetchInventory({ preservePosition: true });
  }, [fetchInventory]);

  const clearFilters = () => {
    setQuery('');
    setDebouncedQuery('');
    setBrand('Tất cả');
    setStatus('Tất cả');
    setSegment('Tất cả');
    setPage(0);
  };

  const handleSelectVariantGroup = (item) => {
    const prevKey = getGroupKey(activeVariant);
    const nextKey = getGroupKey(item);
    setActiveVariant(item);
    if (prevKey !== nextKey) {
      setInnerPage(0);
      setExpandedRow(null);
    }
  };

  const toggleExpand = (serial) => {
    if (expandedRow === serial) {
      setExpandedRow(null);
    } else {
      setExpandedRow(serial);
    }
  };

  const handleOpenBulkConfigPrice = () => {
    if (!canUpdateMachine) {
      requirePermission('MACHINE_UPDATE', showToast, 'Sửa cấu hình & giá hàng loạt');
      return;
    }
    if (!activeVariant || !activeVariant.machines || activeVariant.machines.length === 0) {
      showToast('Không có máy nào để cập nhật', 'danger');
      return;
    }
    setBulkEditVariant(activeVariant);
  };

  const handleOpenFullEdit = async (machine) => {
    if (!canUpdateMachine) {
      requirePermission('MACHINE_UPDATE', showToast, 'Chỉnh sửa thông tin sản phẩm');
      return;
    }
    const validPresets = [
      'BH phần cứng 3 tháng',
      'BH phần cứng 6 tháng',
      'BH phần cứng 9 tháng',
      'BH phần cứng 12 tháng',
      'Bảo hành hãng',
      'Không BH'
    ];
    try {
      const res = await apiMayMoc.getBySerial(machine.serial);
      const m = res?.data || {};
      const currentWp = m.warrantyPeriod ?? machine.warrantyPeriod ?? '';
      const currentExp = m.warrantyExpiry ?? machine.warrantyExpiry ?? '';
      let warrantyOption = '';
      let customWarranty = '';
      if (currentExp || isExternalWarranty(currentWp)) {
        warrantyOption = getExternalWarrantyMatch(currentWp) || 'Bảo hành hãng';
      } else if (validPresets.includes(currentWp)) {
        warrantyOption = currentWp;
      } else if (currentWp) {
        warrantyOption = 'Khác';
        customWarranty = currentWp;
      }

      const fallbackPlatform = activeVariant?.variant?.platform;
      const fallbackModelLine = fallbackPlatform?.modelLine;
      const fallbackBrand = fallbackModelLine?.brand;

      setModalForm({
        newSerial: m.serial || machine.serial || '',
        brand: m.brand || fallbackBrand?.brandName || '',
        productLine: m.productLine || fallbackModelLine?.modelLineName || '',
        modelFull: m.platformCode || m.sourceModelText || fallbackPlatform?.platformCode || '',
        segment: SEGMENT_LABEL_MAP[m.segment || fallbackModelLine?.segmentCode] || '',
        importType: m.intakeType || 'PURCHASE',
        status: m.state || machine.status || 'READY',
        importDate: (m.intakeAt || machine.intakeAt)
          ? String(m.intakeAt || machine.intakeAt).substring(0, 10)
          : getTodayDateString(),
        warrantyOption,
        warrantyExpiry: currentExp ? String(currentExp).substring(0, 10) : '',
        customWarranty,
        cpu: (!m.cpu || m.cpu === 'N/A') ? (activeVariant?.variant?.cpuCode || '') : m.cpu,
        gpu: (!m.gpu || m.gpu === 'ONBOARD' || m.gpu === 'N/A') ? (activeVariant?.variant?.gpuCode || '') : m.gpu,
        ram: m.ram || machine.ram || '16GB',
        ssd: m.ssd || machine.ssd || '512GB',
        touchscreen:
          m.touch === 'YES' || m.touch === 'Cảm ứng' || activeVariant?.variant?.touchFlag === 'YES'
            ? 'Cảm ứng'
            : 'Không cảm ứng',
        screenSize: m.screenSize || activeVariant?.variant?.screenSize || '',
        price: (m.salePrice ?? machine.price) ? String(m.salePrice ?? machine.price) : '',
        notes: m.note ?? machine.notes ?? ''
      });
      setActiveModal({ type: 'EDIT_FULL', payload: { machine, originalSerial: machine.serial } });
    } catch (err) {
      showToast('Không thể tải chi tiết máy: ' + (err.userMessage || err.message), 'danger');
    }
  };

  const handleUpdateSinglePrice = (machine) => {
    if (!requirePermission('MACHINE_UPDATE', showToast, 'Sửa giá bán riêng theo serial')) return;
    setModalForm({ price: machine.price ? machine.price.toString() : '', reason: '' });
    setActiveModal({ type: 'PRICE_SINGLE', payload: { machine } });
  };

  const handleMoveToInspection = (machine) => {
    if (!requirePermission('MACHINE_EXPORT_OTHER', showToast, 'Đưa máy về trạng thái kiểm tra')) return;
    setModalForm({ price: '', reason: '' });
    setActiveModal({ type: 'INSPECTION', payload: { machine } });
  };

  const handleUpdateSingleWarranty = (machine) => {
    if (!requirePermission('MACHINE_UPDATE', showToast, 'Sửa gói bảo hành máy tồn kho')) return;
    const validPresets = [
      'BH phần cứng 3 tháng',
      'BH phần cứng 6 tháng',
      'BH phần cứng 9 tháng',
      'BH phần cứng 12 tháng',
      'Bảo hành hãng',
      'Không BH'
    ];
    let opt = '';
    let custom = '';
    const currentWp = machine.warrantyPeriod || '';
    if (machine.warrantyExpiry || isExternalWarranty(currentWp)) {
      opt = getExternalWarrantyMatch(currentWp) || 'Bảo hành hãng';
    } else if (validPresets.includes(currentWp)) {
      opt = currentWp;
    } else if (currentWp) {
      opt = 'Khác';
      custom = currentWp;
    }
    setModalForm({ 
      price: '', 
      reason: '', 
      warrantyOption: opt, 
      warrantyExpiry: machine.warrantyExpiry ? machine.warrantyExpiry.substring(0, 10) : '',
      customWarranty: custom
    });
    setActiveModal({ type: 'WARRANTY_SINGLE', payload: { machine } });
  };

  const handleExportOther = (machine) => {
    if (!requirePermission('MACHINE_EXPORT_OTHER', showToast, 'Xuất máy khác (ngoài bán hàng)')) return;
    setModalForm({ price: '', reason: '', reference: '' });
    setActiveModal({ type: 'EXPORT_OTHER', payload: { machine } });
  };

  const handleDeleteMachine = async (machine) => {
    if (!requirePermission('MACHINE_DELETE', showToast, 'Xóa serial máy khỏi kho')) return;
    const ok = confirm
      ? await confirm(`Xác nhận xóa vĩnh viễn máy có Serial "${machine.serial}" khỏi kho? (Chỉ xóa được máy chưa phát sinh lịch sử bán/trả)`)
      : window.confirm(`Xác nhận xóa vĩnh viễn máy có Serial "${machine.serial}" khỏi kho?`);
    if (!ok) return;
    try {
      await apiMayMoc.delete(machine.serial);
      showToast(`Đã xóa máy ${machine.serial} khỏi kho thành công`, 'success');
      await fetchInventory({ preservePosition: true });
    } catch (err) {
      showToast('Không thể xóa máy: ' + (err.userMessage || err.message), 'danger');
    }
  };

  const submitModal = async () => {
    setIsSubmitting(true);
    try {
      const { type, payload } = activeModal;
      let focusSerialAfterSave = null;
      let overrideQueryAfterSave = null;

      if (type === 'EDIT_FULL') {
        const trimmedSerial = (modalForm.newSerial || '').trim();
        if (!trimmedSerial) throw new Error('Vui lòng nhập số Serial');
        if (!modalForm.brand?.trim()) throw new Error('Vui lòng nhập Hãng');
        if (!modalForm.productLine?.trim()) throw new Error('Vui lòng nhập Dòng máy');
        if (!modalForm.modelFull?.trim()) throw new Error('Vui lòng nhập Model đầy đủ');
        if (!modalForm.cpu?.trim()) throw new Error('Vui lòng nhập CPU');
        const normalizedRam = normalizeRamValue(modalForm.ram);
        if (!normalizedRam) throw new Error('Vui lòng nhập dung lượng RAM');
        if (!modalForm.ssd?.trim()) throw new Error('Vui lòng chọn dung lượng SSD');

        const resolvedWp = !modalForm.warrantyOption
          ? null
          : isExternalWarranty(modalForm.warrantyOption)
            ? modalForm.warrantyOption
            : modalForm.warrantyOption === 'Khác'
              ? (modalForm.customWarranty ? modalForm.customWarranty.trim() : null)
              : modalForm.warrantyOption;
        const resolvedExpiry =
          isExternalWarranty(modalForm.warrantyOption) && modalForm.warrantyExpiry
            ? modalForm.warrantyExpiry
            : null;
        const parsedPrice = parseCurrency(modalForm.price);

        await apiMayMoc.update(payload.originalSerial, {
          newSerial: trimmedSerial,
          brand: modalForm.brand.trim(),
          productLine: modalForm.productLine.trim(),
          modelFull: modalForm.modelFull.trim(),
          segment: modalForm.segment || '',
          importType: modalForm.importType,
          status: modalForm.status,
          importDate: modalForm.importDate,
          warrantyPeriod: resolvedWp,
          warrantyExpiry: resolvedExpiry,
          cpu: modalForm.cpu.trim(),
          gpu: (modalForm.gpu || '').trim(),
          ram: normalizedRam,
          ssd: modalForm.ssd.trim(),
          touchscreen: modalForm.touchscreen,
          screenSize: (modalForm.screenSize || '').trim(),
          price: parsedPrice ? parsedPrice : null,
          notes: modalForm.notes || ''
        });

        const newSerialUpper = trimmedSerial.toUpperCase();
        focusSerialAfterSave = newSerialUpper;
        expandedRowRef.current = newSerialUpper;
        setExpandedRow(newSerialUpper);

        // Nếu người dùng đang tìm đúng số Serial cũ vừa được sửa lại -> tự cập nhật ô tìm kiếm sang Serial mới để giữ máy trên màn hình
        if (
          query.trim().toUpperCase() === payload.originalSerial.trim().toUpperCase() &&
          newSerialUpper !== payload.originalSerial.trim().toUpperCase()
        ) {
          setQuery(trimmedSerial);
          setDebouncedQuery(trimmedSerial);
          overrideQueryAfterSave = trimmedSerial;
        }

        showToast('Đã cập nhật trực tiếp thông tin sản phẩm thành công!', 'success');
        loadFilterOptions();
      } else if (type === 'PRICE_SINGLE') {
        const newPrice = parseCurrency(modalForm.price);
        if (!newPrice || isNaN(newPrice)) throw new Error("Giá không hợp lệ");
        await apiMayMoc.update(payload.machine.serial, { price: newPrice });
        showToast('Cập nhật giá thành công', 'success');
      } else if (type === 'WARRANTY_SINGLE') {
        const resolvedWp = !modalForm.warrantyOption
          ? null
          : isExternalWarranty(modalForm.warrantyOption)
            ? modalForm.warrantyOption
            : modalForm.warrantyOption === 'Khác'
              ? (modalForm.customWarranty ? modalForm.customWarranty.trim() : null)
              : modalForm.warrantyOption;
        const resolvedExpiry = isExternalWarranty(modalForm.warrantyOption) && modalForm.warrantyExpiry
          ? modalForm.warrantyExpiry
          : null;
        await apiMayMoc.update(payload.machine.serial, { 
          warrantyPeriod: resolvedWp,
          warrantyExpiry: resolvedExpiry
        });
        showToast('Cập nhật bảo hành thành công', 'success');
      } else if (type === 'INSPECTION') {
        if (!modalForm.reason.trim()) throw new Error("Vui lòng nhập lý do");
        await apiMayMoc.update(payload.machine.serial, { status: 'NEEDS_INSPECTION', notes: modalForm.reason });
        showToast('Đã đưa máy về trạng thái kiểm tra', 'success');
      } else if (type === 'EXPORT_OTHER') {
        if (!modalForm.reason.trim()) throw new Error("Vui lòng nhập lý do xuất");
        await apiMayMoc.update(payload.machine.serial, {
          status: 'CLOSED',
          closeType: 'OTHER',
          notes: modalForm.reason.trim(),
          reference: modalForm.reference ? modalForm.reference.trim() : null
        });
        showToast('Đã xuất máy thành công! Bạn có thể xem lại tại Sổ xuất khác.', 'success');
      }
      
      setActiveModal({ type: null, payload: null });
      await fetchInventory({
        preservePosition: true,
        focusSerial: focusSerialAfterSave,
        overrideQuery: overrideQueryAfterSave
      });
    } catch (err) {
      showToast('Thao tác thất bại: ' + (err.userMessage || err.message), 'danger');
    } finally {
      setIsSubmitting(false);
    }
  };

  const hasActiveSearchOrFilter = query.trim().length > 0 || brand !== 'Tất cả' || status !== 'Tất cả' || segment !== 'Tất cả';

  return (
    <div className="container-fluid p-0">
      <div className="d-flex flex-wrap gap-2 gap-md-3 mb-4 align-items-center">
        <div className="flex-grow-1 position-relative" style={{ minWidth: '220px', maxWidth: '420px' }}>
          <Search size={16} className="position-absolute text-secondary" style={{ left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
          <input
            className="form-control ps-5"
            style={{ height: '40px' }}
            placeholder="Nhập dòng máy, model, cấu hình hoặc serial để tra cứu..."
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                setDebouncedQuery(query);
                setPage(0);
              }
            }}
            autoFocus
          />
        </div>
        <select className="form-select flex-grow-1 flex-sm-grow-0" style={{ width: 'auto', minWidth: '150px', height: '40px' }} value={segment} onChange={e => { setSegment(e.target.value); setPage(0); }}>
          <option value="Tất cả">Phân khúc: Tất cả</option>
          {filterOptions.segments.map(seg => (
            <option key={seg} value={seg}>{seg}</option>
          ))}
        </select>
        <select className="form-select flex-grow-1 flex-sm-grow-0" style={{ width: 'auto', minWidth: '130px', height: '40px' }} value={brand} onChange={e => { setBrand(e.target.value); setPage(0); }}>
          <option value="Tất cả">Hãng: Tất cả</option>
          {filterOptions.brands.map(b => (
            <option key={b} value={b}>{b}</option>
          ))}
        </select>
        <select className="form-select flex-grow-1 flex-sm-grow-0" style={{ width: 'auto', minWidth: '140px', height: '40px' }} value={status} onChange={e => { setStatus(e.target.value); setPage(0); }}>
          <option value="Tất cả">Trạng thái: Tất cả</option>
          <option value="READY">Sẵn sàng bán</option>
          <option value="NEEDS_INSPECTION">Cần kiểm tra</option>
        </select>
        {hasActiveSearchOrFilter && (
          <button className="btn btn-outline-secondary" style={{ height: '40px' }} onClick={clearFilters}>Xóa bộ lọc</button>
        )}
        <button 
          className="btn btn-warning d-flex align-items-center gap-2 text-dark fw-medium ms-auto shadow-sm" 
          style={{ height: '40px' }}
          onClick={() => setShowExportHistory(true)}
          title="Xem danh sách toàn bộ các máy đã xuất khác ngoài bán hàng"
        >
          <History size={16} />
          <span>Sổ xuất khác</span>
        </button>
      </div>

      {hasActiveCriteria && (
        <div className="d-flex justify-content-between align-items-center mb-3">
          <p className="text-secondary small mb-0 fw-medium">
            {isSearching && results.length === 0
              ? 'Đang tra cứu tồn kho...'
              : pageInfo.totalElements > 0
                ? `${pageInfo.totalElements} cấu hình tồn kho (${results.reduce((sum, item) => sum + (item.totalCount || 0), 0)} máy đang hiển thị trên trang)`
                : 'Không tìm thấy máy phù hợp'}
          </p>

          {pageInfo.totalPages > 1 && (
            <div className="d-flex gap-2 align-items-center">
              <button className="btn btn-sm btn-outline-secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>Trước</button>
              <span className="small text-secondary">Trang {page + 1} / {pageInfo.totalPages}</span>
              <button className="btn btn-sm btn-outline-secondary" disabled={page >= pageInfo.totalPages - 1} onClick={() => setPage(page + 1)}>Sau</button>
            </div>
          )}
        </div>
      )}

      {!hasActiveCriteria && !hasActiveSearchOrFilter ? (
        <div className="card border-0 shadow-sm rounded-4 p-5 text-center bg-white">
          <div className="mx-auto mb-3 d-flex align-items-center justify-content-center rounded-circle bg-primary bg-opacity-10 text-primary" style={{ width: '68px', height: '68px' }}>
            <Search size={32} />
          </div>
          <h5 className="fw-bold text-dark mb-2">Nhập từ khóa hoặc chọn bộ lọc để tra cứu tồn kho</h5>
          <p className="text-secondary small mb-0 mx-auto" style={{ maxWidth: '520px' }}>
            Gõ tên dòng máy, model, cấu hình (CPU, RAM, SSD), mã cấu hình hoặc số Serial vào ô tìm kiếm, hoặc chọn Phân khúc / Hãng / Trạng thái ở trên để tải dữ liệu.
          </p>
        </div>
      ) : (isSearching || query !== debouncedQuery) && results.length === 0 ? (
        <div className="card border-0 shadow-sm rounded-4 p-5 text-center bg-white">
          <div className="spinner-border text-primary mx-auto mb-3" role="status" />
          <div className="text-secondary fw-medium small">Đang tìm kiếm dữ liệu tồn kho...</div>
        </div>
      ) : results.length > 0 ? (
        <div className="row g-4 align-items-start">
        {/* Left Column - Variants */}
        <div className="col-xl-4 col-lg-4 col-md-12 d-flex flex-column gap-3 mb-4 mb-lg-0">
          {results.map(item => {
            const variantSubtitle = getGroupDisplayName(item);
            
            let segmentVal = 'Chưa phân loại';
            const segCode = item?.variant?.platform?.modelLine?.segmentCode;
            if (segCode === 'OFFICE') segmentVal = 'Văn phòng';
            else if (segCode === 'GAMING') segmentVal = 'Gaming';
            else if (segCode === 'WORKSTATION') segmentVal = 'Máy trạm';
            else if (segCode) segmentVal = segCode;

            const itemKey = getGroupKey(item);
            const isItemActive = itemKey && getGroupKey(activeVariant) === itemKey;

            return (
              <div key={itemKey || item?.variant?.id} 
                  className={`card shadow-sm border p-3 ${isItemActive ? 'border-primary shadow' : ''}`}
                  onClick={() => handleSelectVariantGroup(item)}
                  style={{ cursor: 'pointer', transition: 'all 0.2s ease' }}>
                <div className="d-flex justify-content-between align-items-start mb-1">
                  <div className="fw-bold text-dark">{item?.variant?.platform?.platformCode || getDisplayName(item?.variant)}</div>
                  <div className="text-end d-flex flex-column align-items-end">
                    <div className={`fw-bold ${(item?.totalCount || 0) > 1 ? 'text-success' : 'text-warning'}`}>Tồn: {item?.totalCount || 0}</div>
                    <div className="text-secondary" style={{fontSize: '11px', marginTop: '2px'}}>Giá đại diện</div>
                    <div className={`fw-bold text-primary ${(!item?.machines?.length || !item.machines[0]?.price) ? '' : ''}`}>
                      {(item?.machines?.length > 0 && item.machines[0]?.price) ? formatCurrency(item.machines[0].price) + ' đ' : 'Chưa có giá'}
                    </div>
                  </div>
                </div>
                <div className="small text-secondary mb-3">{variantSubtitle}</div>
                <div className="d-flex gap-2 mb-3">
                  <span className="badge rounded-pill bg-info-subtle text-info-emphasis border border-info-subtle">{segmentVal}</span>
                </div>
                <div className="small text-secondary opacity-75" style={{fontSize: '12px'}}>
                  Code: {item?.config?.configId || item?.variant?.variantId || 'DM-000000 - BT-000000'}
                </div>
              </div>
            );
          })}
        </div>

        {/* Right Column - Detail */}
        {activeVariant && activeVariant.variant && (
          <div className="col-xl-8 col-lg-8 col-md-12">
            <div className="card shadow-sm border-0 p-3 p-md-4 sticky-top" style={{ top: '1rem', zIndex: 1 }}>
              <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-4">
                <div className="min-w-0 flex-grow-1">
                  <h4 className="fw-bold text-dark mb-1">Chi tiết cấu hình</h4>
                  <h5 className="fw-bold text-dark mb-1">{activeVariant?.variant?.platform?.platformCode || getDisplayName(activeVariant?.variant)}</h5>
                  <p className="small text-secondary mb-0">
                    {getGroupDisplayName(activeVariant)}
                  </p>
                </div>
                <button
                  className={`btn btn-sm fw-medium d-inline-flex align-items-center gap-1 flex-shrink-0 text-nowrap ${canUpdateMachine ? 'btn-outline-primary' : 'btn-outline-secondary opacity-75'}`}
                  onClick={handleOpenBulkConfigPrice}
                  title={canUpdateMachine ? 'Tùy chỉnh cấu hình và giá bán cho các máy trong nhóm này' : 'Cần quyền: Sửa giá bán & Bảo hành máy tồn kho (MACHINE_UPDATE)'}
                >
                  {canUpdateMachine ? <Edit3 size={13} /> : <Lock size={13} />}
                  <span>Sửa cấu hình & giá</span>
                </button>
              </div>

              <div className="row g-3 mb-4 pb-4 border-bottom">
                <div className="col-6 col-lg-3">
                  <div className="border rounded p-3 d-flex flex-column h-100 bg-light">
                    <div className="d-flex align-items-center gap-2 mb-2">
                      <span className="rounded-circle bg-success" style={{width: '8px', height: '8px'}}></span>
                      <span className="small text-secondary fw-medium">Máy đang tồn</span>
                    </div>
                    <div className="fs-4 fw-bold text-dark mt-auto">{activeVariant.totalCount || 0}</div>
                  </div>
                </div>
                <div className="col-6 col-lg-3">
                  <div className="border rounded p-3 d-flex flex-column h-100 bg-light">
                    <div className="d-flex align-items-center gap-2 mb-2">
                      <span className="rounded-circle bg-success" style={{width: '8px', height: '8px'}}></span>
                      <span className="small text-secondary fw-medium">Sẵn sàng bán</span>
                    </div>
                    <div className="fs-4 fw-bold text-dark mt-auto">{activeVariant.readyCount || 0}</div>
                  </div>
                </div>
                <div className="col-6 col-lg-3">
                  <div className="border rounded p-3 d-flex flex-column h-100 bg-light">
                    <div className="d-flex align-items-center gap-2 mb-2">
                      <span className="rounded-circle bg-warning" style={{width: '8px', height: '8px'}}></span>
                      <span className="small text-secondary fw-medium">Cần kiểm tra</span>
                    </div>
                    <div className="fs-4 fw-bold text-dark mt-auto">{activeVariant.inspectionCount || 0}</div>
                  </div>
                </div>
                <div className="col-6 col-lg-3">
                  <div className="border rounded p-3 d-flex flex-column h-100 bg-light">
                    <div className="d-flex align-items-center gap-2 mb-2">
                      <span className="rounded-circle bg-primary" style={{width: '8px', height: '8px'}}></span>
                      <span className="small text-secondary fw-medium">Đã xuất</span>
                    </div>
                    <div className="fs-4 fw-bold text-dark mt-auto">0</div>
                  </div>
                </div>
              </div>

              <div className="mt-2">
                <div className="d-flex justify-content-between align-items-center mb-3">
                  <h5 className="fw-bold text-dark m-0">Danh sách serial</h5>
                  <span className="small text-secondary fw-medium">{(activeVariant?.machines || []).length} serial / vòng tồn</span>
                </div>
                <div className="table-responsive">
                  <table className="table table-hover align-middle">
                    <thead className="table-light text-secondary small text-uppercase">
                      <tr>
                        <th className="ps-3 py-3">Serial</th>
                        <th className="py-3">Cấu hình (RAM/SSD)</th>
                        <th className="py-3">Trạng thái</th>
                        <th className="py-3">Ngày nhập</th>
                        <th className="py-3">Bảo hành</th>
                        <th className="py-3">Giá bán</th>
                        <th className="pe-3 py-3">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(activeVariant?.machines || []).slice(innerPage * 5, (innerPage + 1) * 5).map((machine, index) => {
                        const isExpanded = expandedRow === machine.serial;
                        return (
                          <React.Fragment key={machine.serial}>
                            <tr className={isExpanded ? 'border-start border-primary border-3' : ''}>
                              <td className="ps-3"><strong>{machine.serial}</strong></td>
                              <td><span className="small fw-medium text-dark">{machine.ram} | {machine.ssd}</span></td>
                              <td>
                                <span className={`badge rounded-pill border py-1 px-2 ${machine.status === 'READY' ? 'bg-success-subtle text-success border-success-subtle' : 'bg-warning-subtle text-warning-emphasis border-warning-subtle'}`}>
                                  {formatCycleState(machine.status).toUpperCase()}
                                </span>
                              </td>
                              <td>{formatDate(machine.intakeAt)}</td>
                              <td>
                                <span className="badge bg-light text-dark border">
                                  {machine.warrantyPeriod || 'Không BH'}
                                </span>
                                {machine.warrantyExpiry ? (
                                  <div className="text-muted" style={{ fontSize: '11px' }}>
                                    Hãng: {formatDate(machine.warrantyExpiry)}
                                  </div>
                                ) : (
                                  machine.warrantyPeriod && machine.warrantyPeriod !== 'Không BH' && (
                                    <div className="text-secondary opacity-75" style={{ fontSize: '11px' }}>
                                      Kích hoạt khi bán
                                    </div>
                                  )
                                )}
                              </td>
                              <td className="text-nowrap">{machine.price ? formatCurrency(machine.price) + ' đ' : '—'}</td>
                              <td className="pe-3 text-nowrap">
                                <button className="btn btn-sm btn-outline-secondary text-nowrap" onClick={() => toggleExpand(machine.serial)}>
                                  {isExpanded ? 'Thu gọn' : 'Chi tiết'}
                                </button>
                              </td>
                            </tr>
                            {isExpanded && (
                              <tr className="border-start border-primary border-3 bg-light">
                                <td colSpan="7" className="p-3 p-md-4 border-bottom">
                                  <div className="d-flex flex-column align-items-center">
                                    <div className="d-flex align-items-start justify-content-between mb-4 position-relative w-100" style={{ maxWidth: '520px' }}>
                                      <div className="position-absolute bg-success" style={{height: '2px', top: '12px', left: '10%', right: '10%', zIndex: 1}}></div>
                                      
                                      <div className="d-flex flex-column align-items-center position-relative z-2" style={{width: '100px'}}>
                                        <div className="rounded-circle bg-success text-white d-flex align-items-center justify-content-center mb-2" style={{width: '24px', height: '24px'}}>
                                          <Check size={14} />
                                        </div>
                                        <div className="small fw-bold text-dark mb-1">Nhập kho</div>
                                        <div className="text-secondary opacity-75" style={{fontSize: '11px'}}>{formatDate(machine.intakeAt)}</div>
                                      </div>
                                      
                                      <div className="d-flex flex-column align-items-center position-relative z-2" style={{width: '100px'}}>
                                        <div className="rounded-circle bg-success text-white d-flex align-items-center justify-content-center mb-2" style={{width: '24px', height: '24px'}}>
                                          <Check size={14} />
                                        </div>
                                        <div className="small fw-bold text-dark mb-1">Kiểm tra đạt</div>
                                        <div className="text-secondary opacity-75" style={{fontSize: '11px'}}>—</div>
                                      </div>

                                      <div className="d-flex flex-column align-items-center position-relative z-2" style={{width: '100px'}}>
                                        <div className="rounded-circle bg-success text-white d-flex align-items-center justify-content-center mb-2" style={{width: '24px', height: '24px'}}>
                                          <Check size={14} />
                                        </div>
                                        <div className="small fw-bold text-dark mb-1">Trạng thái hiện tại</div>
                                        <div className="text-secondary fw-medium" style={{fontSize: '12px'}}>{formatCycleState(machine.status).toUpperCase()}</div>
                                      </div>
                                    </div>

                                    <div className="d-flex flex-wrap gap-2 justify-content-end w-100">
                                      <button
                                        className={`btn btn-sm d-flex align-items-center gap-1 ${canUpdateMachine ? 'btn-primary' : 'btn-light text-muted border'}`}
                                        onClick={() => handleOpenFullEdit(machine)}
                                        title={canUpdateMachine ? 'Chỉnh sửa toàn bộ thông tin máy và số Serial trực tiếp' : 'Cần quyền: Sửa thông tin máy (MACHINE_UPDATE hoặc IMPORT_MACHINE)'}
                                      >
                                        {canUpdateMachine ? <Edit3 size={13} /> : <Lock size={12} />}
                                        <span>Chỉnh sửa máy</span>
                                      </button>
                                      <button
                                        className={`btn btn-sm d-flex align-items-center gap-1 ${canUpdateMachine ? 'btn-outline-secondary' : 'btn-light text-muted border'}`}
                                        onClick={() => handleUpdateSingleWarranty(machine)}
                                        title={canUpdateMachine ? 'Sửa gói bảo hành của máy' : 'Cần quyền: Sửa giá bán & Bảo hành máy tồn kho (MACHINE_UPDATE)'}
                                      >
                                        {!canUpdateMachine && <Lock size={12} />}
                                        <span>Sửa bảo hành</span>
                                      </button>
                                      <button
                                        className={`btn btn-sm d-flex align-items-center gap-1 ${canUpdateMachine ? 'btn-outline-secondary' : 'btn-light text-muted border'}`}
                                        onClick={() => handleUpdateSinglePrice(machine)}
                                        title={canUpdateMachine ? 'Sửa giá bán riêng cho serial này' : 'Cần quyền: Sửa giá bán & Bảo hành máy tồn kho (MACHINE_UPDATE)'}
                                      >
                                        {!canUpdateMachine && <Lock size={12} />}
                                        <span>Sửa giá riêng</span>
                                      </button>
                                      <button
                                        className={`btn btn-sm d-flex align-items-center gap-1 ${canExportOther ? 'btn-outline-secondary' : 'btn-light text-muted border'}`}
                                        onClick={() => handleMoveToInspection(machine)}
                                        title={canExportOther ? 'Chuyển máy về trạng thái Cần kiểm tra' : 'Cần quyền: Xuất máy khác & Đưa về kiểm tra (MACHINE_EXPORT_OTHER)'}
                                      >
                                        {!canExportOther && <Lock size={12} />}
                                        <span>Đưa về kiểm tra</span>
                                      </button>
                                      <button
                                        className={`btn btn-sm d-flex align-items-center gap-1 ${canExportOther ? 'btn-outline-danger' : 'btn-light text-muted border'}`}
                                        onClick={() => handleExportOther(machine)}
                                        title={canExportOther ? 'Xuất máy khác không ghi nhận doanh thu' : 'Cần quyền: Xuất máy khác & Đưa về kiểm tra (MACHINE_EXPORT_OTHER)'}
                                      >
                                        {!canExportOther && <Lock size={12} />}
                                        <span>Xuất khác</span>
                                      </button>
                                      <button
                                        className={`btn btn-sm d-flex align-items-center gap-1 ${canDeleteMachine ? 'btn-danger' : 'btn-light text-muted border'}`}
                                        onClick={() => handleDeleteMachine(machine)}
                                        title={canDeleteMachine ? 'Xóa vĩnh viễn serial này khỏi kho' : 'Cần quyền: Xóa máy khỏi kho (MACHINE_DELETE)'}
                                      >
                                        {canDeleteMachine ? <Trash2 size={12} /> : <Lock size={12} />}
                                        <span>Xóa máy</span>
                                      </button>
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {(activeVariant?.machines || []).length > 5 && (
                  <div className="d-flex justify-content-center gap-2 align-items-center mt-3">
                    <button className="btn btn-sm btn-outline-secondary" disabled={innerPage === 0} onClick={() => setInnerPage(innerPage - 1)}>Trước</button>
                    <span className="small text-secondary">Trang {innerPage + 1} / {Math.ceil(activeVariant.machines.length / 5)}</span>
                    <button className="btn btn-sm btn-outline-secondary" disabled={innerPage >= Math.ceil(activeVariant.machines.length / 5) - 1} onClick={() => setInnerPage(innerPage + 1)}>Sau</button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
        </div>
      ) : (
        <div className="text-center p-5 text-secondary">
          <Search size={48} className="mb-3 opacity-50" />
          <h4 className="fw-bold text-dark mb-2">Không tìm thấy máy trong kho</h4>
          <p>Thử thay đổi từ khóa tìm kiếm hoặc chọn lại bộ lọc tra cứu</p>
        </div>
      )}

      {/* Render Modals */}
      {activeModal.type && (
        <div className="modal fade show d-block" style={{ backgroundColor: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(2px)' }} tabIndex="-1">
          <div className={`modal-dialog modal-dialog-centered ${activeModal.type === 'EDIT_FULL' ? 'modal-lg modal-dialog-scrollable' : ''}`}>
            <div className="modal-content border-0 shadow-lg" style={{ borderRadius: '12px' }}>

              {activeModal.type === 'EDIT_FULL' && (
                <>
                  <datalist id="edit-brand-options">
                    {filterOptions.brands.map(b => <option key={b} value={b} />)}
                  </datalist>
                  <datalist id="edit-line-options">
                    {filterOptions.productLines.map(l => <option key={l} value={l} />)}
                  </datalist>
                  <datalist id="edit-model-options">
                    {filterOptions.models.map(m => <option key={m} value={m} />)}
                  </datalist>
                  <datalist id="edit-cpu-options">
                    {filterOptions.cpus.map(c => <option key={c} value={c} />)}
                  </datalist>
                  <datalist id="edit-gpu-options">
                    {filterOptions.gpus.map(g => <option key={g} value={g} />)}
                  </datalist>
                  <datalist id="edit-ram-options">
                    {filterOptions.rams.map(r => <option key={r} value={r} />)}
                  </datalist>
                  <datalist id="edit-screen-options">
                    {filterOptions.screenSizes.map(s => <option key={s} value={s} />)}
                  </datalist>

                  <div className="modal-header border-bottom p-4">
                    <div>
                      <h5 className="modal-title fw-bold mb-1">Chỉnh sửa trực tiếp thông tin sản phẩm</h5>
                      <div className="text-secondary small">
                        Cập nhật trực tiếp trên máy gốc <strong className="font-monospace text-dark">{activeModal.payload.originalSerial}</strong> — không tạo sản phẩm mới
                      </div>
                    </div>
                  </div>

                  <div className="modal-body p-4">
                    <div className="row g-3">
                      <div className="col-12 col-sm-6">
                        <label className="form-label fw-semibold text-dark small mb-1">
                          Số Serial <span className="text-danger">*</span>
                        </label>
                        <input
                          type="text"
                          className="form-control font-monospace fw-bold"
                          value={modalForm.newSerial || ''}
                          onChange={e => setModalForm({ ...modalForm, newSerial: e.target.value })}
                          placeholder="Nhập lại số Serial đúng..."
                        />
                        {modalForm.newSerial &&
                          modalForm.newSerial.trim().toUpperCase() !== activeModal.payload.originalSerial.toUpperCase() && (
                            <div className="text-primary small fw-medium mt-1" style={{ fontSize: '0.76rem' }}>
                              Đổi Serial trực tiếp: {activeModal.payload.originalSerial} → {modalForm.newSerial.trim().toUpperCase()}
                            </div>
                          )}
                      </div>

                      <div className="col-12 col-sm-6">
                        <label className="form-label fw-semibold text-dark small mb-1">
                          Hãng <span className="text-danger">*</span>
                        </label>
                        <input
                          type="text"
                          className="form-control"
                          list="edit-brand-options"
                          value={modalForm.brand || ''}
                          onChange={e => setModalForm({ ...modalForm, brand: e.target.value })}
                        />
                      </div>

                      <div className="col-12 col-sm-6">
                        <label className="form-label fw-semibold text-dark small mb-1">
                          Dòng máy <span className="text-danger">*</span>
                        </label>
                        <input
                          type="text"
                          className="form-control"
                          list="edit-line-options"
                          value={modalForm.productLine || ''}
                          onChange={e => setModalForm({ ...modalForm, productLine: e.target.value })}
                        />
                      </div>

                      <div className="col-12 col-sm-6">
                        <label className="form-label fw-semibold text-dark small mb-1">
                          Model đầy đủ <span className="text-danger">*</span>
                        </label>
                        <input
                          type="text"
                          className="form-control"
                          list="edit-model-options"
                          value={modalForm.modelFull || ''}
                          onChange={e => setModalForm({ ...modalForm, modelFull: e.target.value })}
                        />
                      </div>

                      <div className="col-12 col-sm-4">
                        <label className="form-label fw-semibold text-dark small mb-1">Phân khúc</label>
                        <select
                          className="form-select"
                          value={modalForm.segment || ''}
                          onChange={e => setModalForm({ ...modalForm, segment: e.target.value })}
                        >
                          <option value="">Tự đề xuất theo dòng máy</option>
                          <option value="Văn phòng (Office)">Văn phòng (Office)</option>
                          <option value="Gaming">Gaming</option>
                          <option value="Máy trạm (Workstation)">Máy trạm (Workstation)</option>
                          <option value="MacBook">MacBook</option>
                        </select>
                      </div>

                      <div className="col-12 col-sm-4">
                        <label className="form-label fw-semibold text-dark small mb-1">Nghiệp vụ nhập</label>
                        <select
                          className="form-select"
                          value={modalForm.importType || 'PURCHASE'}
                          onChange={e => setModalForm({ ...modalForm, importType: e.target.value })}
                        >
                          <option value="PURCHASE">{INTAKE_TYPE_MAP.PURCHASE}</option>
                          <option value="CUSTOMER_BUYBACK">{INTAKE_TYPE_MAP.CUSTOMER_BUYBACK}</option>
                          <option value="CUSTOMER_RETURN">{INTAKE_TYPE_MAP.CUSTOMER_RETURN}</option>
                          <option value="OPENING_BALANCE">{INTAKE_TYPE_MAP.OPENING_BALANCE}</option>
                        </select>
                      </div>

                      <div className="col-12 col-sm-4">
                        <label className="form-label fw-semibold text-dark small mb-1">Trạng thái</label>
                        <select
                          className="form-select"
                          value={modalForm.status || 'READY'}
                          onChange={e => setModalForm({ ...modalForm, status: e.target.value })}
                        >
                          <option value="READY">{CYCLE_STATE_MAP.READY}</option>
                          <option value="NEEDS_INSPECTION">{CYCLE_STATE_MAP.NEEDS_INSPECTION}</option>
                        </select>
                      </div>

                      <div className="col-12 col-sm-6">
                        <label className="form-label fw-semibold text-dark small mb-1">Ngày nhập</label>
                        <input
                          type="date"
                          className="form-control"
                          value={modalForm.importDate || ''}
                          onChange={e => setModalForm({ ...modalForm, importDate: e.target.value })}
                        />
                      </div>

                      <div className="col-12 col-sm-6">
                        <label className="form-label fw-semibold text-dark small mb-1">Gói bảo hành</label>
                        <select
                          className="form-select"
                          value={modalForm.warrantyOption || ''}
                          onChange={e => setModalForm({ ...modalForm, warrantyOption: e.target.value })}
                        >
                          <option value="">-- Chưa gán (Cập nhật sau) --</option>
                          <option value="BH phần cứng 3 tháng">BH phần cứng 3 tháng</option>
                          <option value="BH phần cứng 6 tháng">BH phần cứng 6 tháng</option>
                          <option value="BH phần cứng 9 tháng">BH phần cứng 9 tháng</option>
                          <option value="BH phần cứng 12 tháng">BH phần cứng 12 tháng</option>
                          <option value="Bảo hành hãng">Bảo hành hãng</option>
                          <option value="Bảo hành FPT">Bảo hành FPT</option>
                          <option value="Bảo hành TGDD">Bảo hành TGDD</option>
                          <option value="Bảo hành DMX">Bảo hành DMX</option>
                          <option value="Không BH">Không BH</option>
                          <option value="Khác">Khác (Tự nhập)</option>
                        </select>
                      </div>

                      {isExternalWarranty(modalForm.warrantyOption) && (
                        <div className="col-12">
                          <label className="form-label fw-semibold text-primary small mb-1">
                            Ngày kết thúc {modalForm.warrantyOption.toLowerCase()} (Không bắt buộc)
                          </label>
                          <input
                            type="date"
                            className="form-control border-primary-subtle"
                            value={modalForm.warrantyExpiry || ''}
                            onChange={e => setModalForm({ ...modalForm, warrantyExpiry: e.target.value })}
                          />
                        </div>
                      )}

                      {modalForm.warrantyOption === 'Khác' && (
                        <div className="col-12">
                          <label className="form-label fw-semibold text-dark small mb-1">
                            Nội dung gói bảo hành tùy chỉnh
                          </label>
                          <input
                            type="text"
                            className="form-control"
                            placeholder="VD: Bảo hành 1 đổi 1 trong 30 ngày..."
                            value={modalForm.customWarranty || ''}
                            onChange={e => setModalForm({ ...modalForm, customWarranty: e.target.value })}
                          />
                        </div>
                      )}

                      <div className="col-12 pt-2 border-top">
                        <div className="fw-bold text-dark small text-uppercase">Cấu hình & Giá bán</div>
                      </div>

                      <div className="col-12 col-sm-6">
                        <label className="form-label fw-semibold text-dark small mb-1">
                          CPU <span className="text-danger">*</span>
                        </label>
                        <input
                          type="text"
                          className="form-control"
                          list="edit-cpu-options"
                          value={modalForm.cpu || ''}
                          onChange={e => setModalForm({ ...modalForm, cpu: e.target.value })}
                        />
                      </div>

                      <div className="col-12 col-sm-6">
                        <label className="form-label fw-semibold text-dark small mb-1">GPU</label>
                        <input
                          type="text"
                          className="form-control"
                          list="edit-gpu-options"
                          placeholder="Intel Iris Xe / RTX..."
                          value={modalForm.gpu || ''}
                          onChange={e => setModalForm({ ...modalForm, gpu: e.target.value })}
                        />
                      </div>

                      <div className="col-12 col-sm-4">
                        <label className="form-label fw-semibold text-dark small mb-1">
                          RAM <span className="text-danger">*</span>
                        </label>
                        <input
                          type="text"
                          className="form-control"
                          list="edit-ram-options"
                          maxLength={30}
                          placeholder="VD: 16GB, 24GB..."
                          value={modalForm.ram || ''}
                          onChange={e => setModalForm({ ...modalForm, ram: e.target.value })}
                          onBlur={() => setModalForm(prev => ({ ...prev, ram: normalizeRamValue(prev.ram) }))}
                        />
                      </div>

                      <div className="col-12 col-sm-4">
                        <label className="form-label fw-semibold text-dark small mb-1">
                          SSD <span className="text-danger">*</span>
                        </label>
                        <select
                          className="form-select"
                          value={modalForm.ssd || '512GB'}
                          onChange={e => setModalForm({ ...modalForm, ssd: e.target.value })}
                        >
                          {DEFAULT_SSD_OPTIONS.map(opt => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </select>
                      </div>

                      <div className="col-12 col-sm-4">
                        <label className="form-label fw-semibold text-dark small mb-1">Cảm ứng</label>
                        <select
                          className="form-select"
                          value={modalForm.touchscreen || 'Không cảm ứng'}
                          onChange={e => setModalForm({ ...modalForm, touchscreen: e.target.value })}
                        >
                          <option value="Không cảm ứng">Không cảm ứng</option>
                          <option value="Cảm ứng">Cảm ứng</option>
                        </select>
                      </div>

                      <div className="col-12 col-sm-4">
                        <label className="form-label fw-semibold text-dark small mb-1">Màn hình</label>
                        <input
                          type="text"
                          className="form-control"
                          list="edit-screen-options"
                          placeholder="VD: 14 inch"
                          value={modalForm.screenSize || ''}
                          onChange={e => setModalForm({ ...modalForm, screenSize: e.target.value })}
                        />
                      </div>

                      <div className="col-12 col-sm-4">
                        <label className="form-label fw-semibold text-dark small mb-1">Giá bán (VND)</label>
                        <input
                          type="text"
                          className="form-control text-success fw-bold"
                          placeholder="Bổ sung sau..."
                          value={formatCurrency(modalForm.price)}
                          onChange={e => setModalForm({ ...modalForm, price: parseCurrency(e.target.value) })}
                        />
                      </div>

                      <div className="col-12 col-sm-4">
                        <label className="form-label fw-semibold text-dark small mb-1">Ghi chú</label>
                        <input
                          type="text"
                          className="form-control"
                          placeholder="Nếu có..."
                          value={modalForm.notes || ''}
                          onChange={e => setModalForm({ ...modalForm, notes: e.target.value })}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="modal-footer border-top p-3 d-flex gap-2">
                    <button
                      type="button"
                      className="btn btn-outline-secondary"
                      onClick={() => setActiveModal({ type: null, payload: null })}
                      disabled={isSubmitting}
                    >
                      Quay lại
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary fw-semibold px-4"
                      onClick={submitModal}
                      disabled={isSubmitting}
                    >
                      {isSubmitting ? 'Đang lưu...' : 'Lưu cập nhật trực tiếp'}
                    </button>
                  </div>
                </>
              )}
              
              {activeModal.type === 'PRICE_SINGLE' && (
                <>
                  <div className="modal-header border-bottom p-4">
                    <h5 className="modal-title fw-bold">Sửa giá riêng theo serial</h5>
                  </div>
                  <div className="modal-body p-4 d-flex flex-column gap-3">
                    <div className="d-flex justify-content-between">
                      <span className="text-secondary small">Serial</span>
                      <span className="fw-bold text-dark">{activeModal.payload.machine.serial}</span>
                    </div>
                    <div className="d-flex justify-content-between">
                      <span className="text-secondary small">Tên máy</span>
                      <span className="fw-bold text-dark">{getDisplayName(activeVariant?.variant)}</span>
                    </div>
                    <div className="d-flex justify-content-between">
                      <span className="text-secondary small">Giá hiện tại</span>
                      <span className="fw-bold text-dark">
                        {activeModal.payload.machine.price ? formatCurrency(activeModal.payload.machine.price) + ' đ' : 'Chưa có'}
                      </span>
                    </div>
                    <div className="d-flex justify-content-between">
                      <span className="text-secondary small">Số máy sẽ áp dụng</span>
                      <span className="fw-bold text-dark">1</span>
                    </div>

                    <div className="mt-2">
                      <label className="form-label fw-semibold text-dark">Giá bán mới <span className="text-danger">*</span></label>
                      <input type="text" className="form-control" 
                        value={formatCurrency(modalForm.price)} 
                        onChange={e => setModalForm({...modalForm, price: parseCurrency(e.target.value)})}
                        placeholder="Nhập giá mới..."
                      />
                    </div>
                    <div className="alert alert-info border-info small mb-0 mt-2 p-3">
                      Sửa riêng chỉ cập nhật máy đang tồn có đúng serial này. Giá của máy đã xuất và hóa đơn bán cũ được giữ nguyên.
                    </div>
                  </div>
                  <div className="modal-footer border-top p-3 d-flex gap-2">
                    <button className="btn btn-outline-secondary" onClick={() => setActiveModal({type: null, payload: null})} disabled={isSubmitting}>Quay lại</button>
                    <button className="btn btn-primary" onClick={submitModal} disabled={isSubmitting}>Kiểm tra thay đổi</button>
                  </div>
                </>
              )}

              {activeModal.type === 'WARRANTY_SINGLE' && (
                <>
                  <div className="modal-header border-bottom p-4">
                    <h5 className="modal-title fw-bold">Gói bảo hành gán cho máy (Kích hoạt khi bán)</h5>
                  </div>
                  <div className="modal-body p-4 d-flex flex-column gap-3">
                    <div className="d-flex justify-content-between">
                      <span className="text-secondary small">Serial</span>
                      <span className="fw-bold text-dark">{activeModal.payload.machine.serial}</span>
                    </div>
                    <div className="d-flex justify-content-between">
                      <span className="text-secondary small">Tên máy</span>
                      <span className="fw-bold text-dark">{getDisplayName(activeVariant?.variant)}</span>
                    </div>
                    <div className="d-flex justify-content-between">
                      <span className="text-secondary small">Gói bảo hành hiện tại</span>
                      <span className="fw-bold text-primary">
                        {activeModal.payload.machine.warrantyPeriod || 'Không BH'}
                        {activeModal.payload.machine.warrantyExpiry && (
                          <span className="text-success small ms-1">(Hãng: {formatDate(activeModal.payload.machine.warrantyExpiry)})</span>
                        )}
                      </span>
                    </div>

                    <div className="mt-2">
                      <label className="form-label fw-semibold text-dark">Gói bảo hành gán cho máy</label>
                      <select 
                        className="form-select"
                        value={modalForm.warrantyOption || ''}
                        onChange={e => setModalForm({...modalForm, warrantyOption: e.target.value})}
                      >
                        <option value="">-- Chưa gán gói (Để trống) --</option>
                        <option value="BH phần cứng 3 tháng">BH phần cứng 3 tháng</option>
                        <option value="BH phần cứng 6 tháng">BH phần cứng 6 tháng</option>
                        <option value="BH phần cứng 9 tháng">BH phần cứng 9 tháng</option>
                        <option value="BH phần cứng 12 tháng">BH phần cứng 12 tháng</option>
                        <option value="Bảo hành hãng">Bảo hành hãng</option>
                        <option value="Bảo hành FPT">Bảo hành FPT</option>
                        <option value="Bảo hành TGDD">Bảo hành TGDD</option>
                        <option value="Bảo hành DMX">Bảo hành DMX</option>
                        <option value="Không BH">Không BH</option>
                        <option value="Khác">Khác (Tự nhập)</option>
                      </select>
                    </div>

                    {/* Nếu chọn Bảo hành hãng / FPT / TGDD / DMX -> Xuất hiện ô nhập ngày kết thúc */}
                    {isExternalWarranty(modalForm.warrantyOption) && (
                      <div className="p-3 bg-primary bg-opacity-10 rounded-3 border border-primary border-opacity-25">
                        <label className="form-label fw-bold text-primary mb-1">
                          Ngày kết thúc {modalForm.warrantyOption.toLowerCase()} (Không bắt buộc)
                        </label>
                        <input 
                          type="date" 
                          className="form-control border-primary" 
                          value={modalForm.warrantyExpiry || ''} 
                          onChange={e => setModalForm({...modalForm, warrantyExpiry: e.target.value})} 
                        />
                        <div className="text-muted mt-1 small">
                          * Có thể để trống và cập nhật sau khi tra cứu được trên hệ thống bảo hành tương ứng.
                        </div>
                      </div>
                    )}

                    {/* Nếu chọn Khác (Tự nhập) -> Xuất hiện ô nhập text */}
                    {modalForm.warrantyOption === 'Khác' && (
                      <div>
                        <label className="form-label fw-semibold text-dark mb-1">
                          Nhập nội dung gói bảo hành (Không bắt buộc)
                        </label>
                        <input 
                          type="text" 
                          className="form-control" 
                          placeholder="VD: Bảo hành 1 đổi 1 trong 30 ngày..." 
                          value={modalForm.customWarranty || ''} 
                          onChange={e => setModalForm({...modalForm, customWarranty: e.target.value})} 
                        />
                      </div>
                    )}

                    {!isExternalWarranty(modalForm.warrantyOption) && (
                      <div className="alert alert-info border-info small mb-0 mt-2 p-3">
                        * <strong>Lưu ý:</strong> Gói bảo hành này của cửa hàng được gán cho máy và sẽ tự động bắt đầu tính thời hạn kể từ ngày máy được xuất bán cho khách hàng.
                      </div>
                    )}
                  </div>
                  <div className="modal-footer border-top p-3 d-flex gap-2">
                    <button className="btn btn-outline-secondary" onClick={() => setActiveModal({type: null, payload: null})} disabled={isSubmitting}>Quay lại</button>
                    <button className="btn btn-primary" onClick={submitModal} disabled={isSubmitting}>Lưu bảo hành</button>
                  </div>
                </>
              )}

              {activeModal.type === 'INSPECTION' && (
                <>
                  <div className="modal-header border-bottom p-4">
                    <h5 className="modal-title fw-bold">Đưa về kiểm tra lại</h5>
                  </div>
                  <div className="modal-body p-4 d-flex flex-column gap-3">
                    <div className="d-flex justify-content-between">
                      <span className="text-secondary small">Serial</span>
                      <span className="fw-bold text-dark">{activeModal.payload.machine.serial}</span>
                    </div>
                    <div className="d-flex justify-content-between">
                      <span className="text-secondary small">Trạng thái mới</span>
                      <span className="fw-bold text-dark">CẦN KIỂM TRA</span>
                    </div>
                    <div className="mt-2">
                      <label className="form-label fw-semibold text-dark">Lý do <span className="text-danger">*</span></label>
                      <textarea className="form-control" rows="3"
                        value={modalForm.reason}
                        onChange={e => setModalForm({...modalForm, reason: e.target.value})}
                        placeholder="Mô tả vấn đề phát hiện..."
                      />
                    </div>
                  </div>
                  <div className="modal-footer border-top p-3 d-flex gap-2">
                    <button className="btn btn-outline-secondary" onClick={() => setActiveModal({type: null, payload: null})} disabled={isSubmitting}>Quay lại</button>
                    <button className="btn btn-primary" onClick={submitModal} disabled={isSubmitting}>Kiểm tra dữ liệu</button>
                  </div>
                </>
              )}

              {activeModal.type === 'EXPORT_OTHER' && (
                <>
                  <div className="modal-header border-bottom p-4">
                    <h5 className="modal-title fw-bold d-flex align-items-center gap-2 text-danger">
                      <span>Xuất máy khác (Ngoài bán hàng)</span>
                    </h5>
                  </div>
                  <div className="modal-body p-4 d-flex flex-column gap-3">
                    <div className="d-flex justify-content-between align-items-center">
                      <span className="text-secondary small">Serial máy</span>
                      <span className="fw-bold text-dark font-monospace bg-light px-2 py-1 rounded border">{activeModal.payload.machine.serial}</span>
                    </div>
                    <div className="d-flex justify-content-between align-items-center">
                      <span className="text-secondary small">Trạng thái sau khi xuất</span>
                      <span className="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle">ĐÃ ĐÓNG (XUẤT KHÁC)</span>
                    </div>

                    <div className="mt-1">
                      <label className="form-label fw-semibold text-dark small mb-1">
                        Mã tham chiếu / Số phiếu xuất <span className="text-muted fw-normal">(Không bắt buộc)</span>
                      </label>
                      <input 
                        type="text" 
                        className="form-control" 
                        value={modalForm.reference || ''} 
                        onChange={e => setModalForm({...modalForm, reference: e.target.value})}
                        placeholder="VD: XK-ASUS-BH01, PHIEU-CHUYEN-KHO-02... (Để trống tự sinh mã XK)"
                      />
                    </div>

                    <div className="mt-1">
                      <div className="d-flex justify-content-between align-items-center mb-1">
                        <label className="form-label fw-semibold text-dark small mb-0">Lý do xuất kho <span className="text-danger">*</span></label>
                        <span className="text-muted" style={{ fontSize: '11px' }}>Chọn nhanh:</span>
                      </div>
                      <div className="d-flex flex-wrap gap-1 mb-2">
                        {['Gửi bảo hành hãng', 'Chuyển kho chi nhánh', 'Cho mượn nội bộ', 'Máy hỏng rã xác', 'Thanh lý hao hụt'].map(tag => (
                          <button
                            key={tag}
                            type="button"
                            className="btn btn-sm btn-light border text-secondary px-2 py-0"
                            style={{ fontSize: '11px' }}
                            onClick={() => setModalForm(prev => ({ ...prev, reason: tag }))}
                          >
                            + {tag}
                          </button>
                        ))}
                      </div>
                      <textarea className="form-control" rows="3"
                        value={modalForm.reason}
                        onChange={e => setModalForm({...modalForm, reason: e.target.value})}
                        placeholder="Nhập lý do chi tiết..."
                      />
                    </div>
                    <div className="alert alert-info border-info small mb-0 p-3">
                      Lưu ý: Luồng xuất khác sẽ <b>không</b> tính vào doanh thu bán hàng. Bạn có thể xem lại hoặc <b>nhập lại kho</b> bất cứ lúc nào trong <b>Sổ xuất khác</b>.
                    </div>
                  </div>
                  <div className="modal-footer border-top p-3 d-flex gap-2">
                    <button className="btn btn-outline-secondary" onClick={() => setActiveModal({type: null, payload: null})} disabled={isSubmitting}>Quay lại</button>
                    <button className="btn btn-danger" onClick={submitModal} disabled={isSubmitting}>Xác nhận xuất máy</button>
                  </div>
                </>
              )}

            </div>
          </div>
        </div>
      )}

      {/* Modal sửa cấu hình & giá bán hàng loạt cho nhóm máy */}
      <ModalSuaCauHinhVaGia
        isOpen={Boolean(bulkEditVariant)}
        variantGroup={bulkEditVariant}
        filterOptions={filterOptions}
        onClose={() => setBulkEditVariant(null)}
        showToast={showToast}
        onSuccess={async (data, updatedSerials, oldConfigId) => {
          const totalInGroup = bulkEditVariant?.machines?.length || 0;
          setBulkEditVariant(null);
          loadFilterOptions();

          let overrideQueryAfterSave = null;
          if (
            oldConfigId &&
            data?.targetConfigId &&
            query.trim().toUpperCase() === oldConfigId.trim().toUpperCase() &&
            data.targetConfigId.trim().toUpperCase() !== oldConfigId.trim().toUpperCase() &&
            updatedSerials.length === totalInGroup
          ) {
            setQuery(data.targetConfigId);
            setDebouncedQuery(data.targetConfigId);
            overrideQueryAfterSave = data.targetConfigId;
          }

          const focusSerial = data?.updatedSerials?.[0] || updatedSerials?.[0] || null;
          await fetchInventory({
            preservePosition: true,
            focusSerial,
            overrideQuery: overrideQueryAfterSave
          });
        }}
      />

      {/* Sổ theo dõi & Lịch sử xuất khác */}
      <ModalSoXuatKhac
        isOpen={showExportHistory}
        onClose={() => setShowExportHistory(false)}
        onMachineRestored={() => fetchInventory({ preservePosition: true })}
      />

    </div>
  );
}

