import { useState, useEffect, useRef } from 'react';
import { useToast } from '../../../contexts/notification/NguCanhThongBao';
import { useAuth } from '../../../contexts/NguCanhXacThuc';
import { apiBanHang, apiPhuKien, apiLinhKien, crmApi } from '../../../api';
import {
  formatCurrency,
  parseCurrency,
  getTodayDateString,
  tinhNgayHetHanBaoHanh,
  normalizePhoneInput,
  isValidVietnamPhone,
  isExternalWarranty,
  getExternalWarrantyMatch
} from '../../../utils/dinh_dang';

export function useLogicBanHang() {
  const { showToast, confirm } = useToast();
  const { requirePermission } = useAuth();

  // State: Tìm kiếm máy
  const [searchTerm, setSearchTerm] = useState('');
  const [scannedMachine, setScannedMachine] = useState(null);
  const [matchedMachines, setMatchedMachines] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);

  // State: Form Thông tin bán hàng
  const [formData, setFormData] = useState({
    saleDate: getTodayDateString(),
    salesperson: '',
    discount: '',
    finalPrice: '',
    saleRam: '',
    saleSsd: '',
    customer: '',
    customerPhone: '',
    warrantyOption: 'BH phần cứng 6 tháng',
    warrantyExpiry: '',
    customWarranty: '',
    firstSource: 'TikTok',
    customFirstSource: '',
    lastSource: 'Trực tiếp / Vãng lai',
    customLastSource: '',
    saleNote: '',
    customerType: 'Khách mua lần đầu',
    isStudent: 'Không',
    isShipping: false,
    isDelivered: false,
    deliveryDate: '',
    shippingCarrier: '',
    trackingCode: '',
    shippingAddress: '',
    depositAmount: '',
    codAmount: '',
  });

  const [isUpgraded, setIsUpgraded] = useState(false);
  const [defaultSpecs, setDefaultSpecs] = useState({ ram: '', ssd: '' });

  // State: Phụ kiện, Sạc kèm theo máy & Bộ quà tặng mặc định
  const [availableAccessories, setAvailableAccessories] = useState([]);
  const [allAccessories, setAllAccessories] = useState([]);
  const [selectedAccessories, setSelectedAccessories] = useState([]);
  const [selectedCharger, setSelectedCharger] = useState(null);
  const [chargerSearchTerm, setChargerSearchTerm] = useState('');
  const [showChargerDropdown, setShowChargerDropdown] = useState(false);
  const [accSearchTerm, setAccSearchTerm] = useState('');
  const [showAccDropdown, setShowAccDropdown] = useState(false);
  const [defaultGiftBundle, setDefaultGiftBundle] = useState([]);
  const [showGiftModal, setShowGiftModal] = useState(false);
  const [tempGiftBundle, setTempGiftBundle] = useState([]);
  const [modalSearchTerm, setModalSearchTerm] = useState('');
  const [isSavingGift, setIsSavingGift] = useState(false);
  const defaultGiftBundleRef = useRef([]);

  // State: Nâng cấp linh kiện từ kho (RAM, SSD) & Thu hồi linh kiện swap
  const [availableParts, setAvailableParts] = useState([]);
  const [upgradeRamSku, setUpgradeRamSku] = useState('');
  const [upgradeRamPrice, setUpgradeRamPrice] = useState('');
  const [upgradeSsdSku, setUpgradeSsdSku] = useState('');
  const [upgradeSsdPrice, setUpgradeSsdPrice] = useState('');
  const [swapRamSku, setSwapRamSku] = useState('');
  const [swapSsdSku, setSwapSsdSku] = useState('');

  // State: Đơn hàng vừa bán thành công (dùng để in phiếu xuất kho kiêm bảo hành ngay tại quầy)
  const [saleSuccessOrder, setSaleSuccessOrder] = useState(null);

  // State: Khách hàng nhận diện từ CRM
  const [matchedCrmCustomer, setMatchedCrmCustomer] = useState(null);

  // Tự động nhận diện khách hàng cũ khi nhập SĐT tại quầy
  useEffect(() => {
    const rawPhone = (formData.customerPhone || '').replace(/\D/g, '');
    if (rawPhone.length >= 10) {
      const timer = setTimeout(() => {
        crmApi.searchCustomers({ keyword: rawPhone, size: 1 })
          .then(res => {
            if (res?.success && res?.data?.items?.length > 0) {
              const found = res.data.items[0];
              setMatchedCrmCustomer(found);
              setFormData(prev => {
                const updates = {};
                if (!prev.customer.trim() && found.fullName) {
                  updates.customer = found.fullName;
                }
                if (prev.customerType === 'Khách mua lần đầu') {
                  updates.customerType = 'Khách cũ quay lại';
                }
                return Object.keys(updates).length > 0 ? { ...prev, ...updates } : prev;
              });
            } else {
              setMatchedCrmCustomer(null);
            }
          })
          .catch(() => setMatchedCrmCustomer(null));
      }, 350);
      return () => clearTimeout(timer);
    } else {
      setMatchedCrmCustomer(null);
    }
  }, [formData.customerPhone]);

  // Computed Values (Tính toán)
  const isReady = scannedMachine?.state === 'READY';
  const giftAccessories = selectedAccessories.filter(a => a.isGift);
  const paidAccessories = selectedAccessories.filter(a => !a.isGift);
  const totalPaidAccAmount = paidAccessories.reduce(
    (sum, item) => sum + ((Number(item.price) || 0) * (Number(item.quantity) || 1)),
    0
  );

  const upgradeRamPriceNum = isUpgraded ? (Number(parseCurrency(upgradeRamPrice)) || 0) : 0;
  const upgradeSsdPriceNum = isUpgraded ? (Number(parseCurrency(upgradeSsdPrice)) || 0) : 0;
  const totalUpgradeAmount = upgradeRamPriceNum + upgradeSsdPriceNum;

  const machinePriceNum = Number(parseCurrency(formData.finalPrice)) || 0;
  const discountNum = Number(parseCurrency(formData.discount)) || 0;
  const grandTotal =
    Math.max(0, machinePriceNum - discountNum) +
    totalPaidAccAmount +
    totalUpgradeAmount;

  const fetchData = async () => {
    try {
      const [accRes, allAccRes, giftRes, partsRes] = await Promise.all([
        apiPhuKien.getAvailable(),
        apiPhuKien.getAll().catch(() => null),
        apiPhuKien.getDefaultGifts().catch(() => ({ data: { data: '[]' } })),
        apiLinhKien.getAvailable().catch(() => ({ data: { data: [] } }))
      ]);
      const accList = accRes.data || [];
      const fullAccList = Array.isArray(allAccRes?.data) && allAccRes.data.length > 0 ? allAccRes.data : accList;
      setAvailableAccessories(accList);
      setAllAccessories(fullAccList);
      setAvailableParts(partsRes.data?.data || partsRes.data || []);

      let bundle = [];
      try {
        const raw = giftRes?.data?.data || giftRes?.data;
        bundle = typeof raw === 'string' ? JSON.parse(raw) : (Array.isArray(raw) ? raw : []);
      } catch {
        bundle = [];
      }
      bundle = (Array.isArray(bundle) ? bundle : []).map(item => {
        const matched = accList.find(a => a.sku === item.sku);
        return {
          ...item,
          sku: item.sku,
          name: (item.name && item.name.trim()) ? item.name : (matched?.name || item.sku),
          quantity: Number(item.quantity) || 1,
          price: (item.price !== undefined && item.price !== null && Number(item.price) > 0)
            ? Number(item.price)
            : (Number(matched?.price) || 0)
        };
      });
      setDefaultGiftBundle(bundle);
      defaultGiftBundleRef.current = bundle;
    } catch (err) {
      console.error('Lỗi lấy dữ liệu phụ kiện / bộ quà / linh kiện:', err);
    }
  };

  // Effects: Lấy danh sách phụ kiện, quà tặng, linh kiện
  useEffect(() => {
    fetchData();
  }, []);

  const applyDefaultGiftBundle = (bundleToApply = defaultGiftBundle) => {
    if (!bundleToApply || bundleToApply.length === 0) return;
    const currentCustom = selectedAccessories.filter(a => !a.isFromDefaultBundle);
    const newGifts = bundleToApply.map(item => ({
      sku: item.sku,
      name: item.name,
      quantity: Number(item.quantity) || 1,
      price: Number(item.price) || 0,
      isGift: true,
      isFromDefaultBundle: true
    }));
    setSelectedAccessories([...newGifts, ...currentCustom]);
  };

  useEffect(() => {
    if (scannedMachine) {
      const parsedRam = scannedMachine.ram || '';
      const parsedSsd = scannedMachine.ssd || '';

      setDefaultSpecs({ ram: parsedRam, ssd: parsedSsd });

      const validPresets = [
        'BH phần cứng 3 tháng',
        'BH phần cứng 6 tháng',
        'BH phần cứng 9 tháng',
        'BH phần cứng 12 tháng',
        'Bảo hành hãng',
        'Không BH'
      ];
      let prefillWarrantyOpt = 'BH phần cứng 6 tháng';
      let prefillCustomWarranty = '';
      let prefillWarrantyExpiry = scannedMachine.warrantyExpiry
        ? scannedMachine.warrantyExpiry.substring(0, 10)
        : '';

      if (
        scannedMachine.warrantyExpiry ||
        isExternalWarranty(scannedMachine.warrantyPeriod)
      ) {
        prefillWarrantyOpt = getExternalWarrantyMatch(scannedMachine.warrantyPeriod) || 'Bảo hành hãng';
      } else if (scannedMachine.warrantyPeriod) {
        const wp = scannedMachine.warrantyPeriod.trim();
        const matched = validPresets.find(p => p.toLowerCase() === wp.toLowerCase());
        if (matched) {
          prefillWarrantyOpt = matched;
        } else {
          prefillWarrantyOpt = 'Khác';
          prefillCustomWarranty = wp;
        }
      }

      setFormData(prev => ({
        ...prev,
        finalPrice: scannedMachine.salePrice || '',
        saleDate: getTodayDateString(),
        discount: '0',
        saleRam: parsedRam,
        saleSsd: parsedSsd,
        warrantyOption: prefillWarrantyOpt,
        warrantyExpiry: prefillWarrantyExpiry,
        customWarranty: prefillCustomWarranty,
      }));
      setIsUpgraded(false);
      setUpgradeRamSku('');
      setUpgradeRamPrice('');
      setUpgradeSsdSku('');
      setUpgradeSsdPrice('');
      setSwapRamSku('');
      setSwapSsdSku('');
      setSelectedCharger(null);
      setChargerSearchTerm('');
      setShowChargerDropdown(false);

      if (defaultGiftBundleRef.current && defaultGiftBundleRef.current.length > 0) {
        applyDefaultGiftBundle(defaultGiftBundleRef.current);
      }
    }
  }, [scannedMachine]);

  // Handlers
  const handleFormChange = (field, value) => setFormData(prev => ({ ...prev, [field]: value }));

  const handleSelectAccessory = (acc) => {
    if (acc.quantity <= 0) return;
    const existing = selectedAccessories.find(sa => !sa.isCustom && sa.sku === acc.sku && !sa.isFromDefaultBundle);
    if (existing) {
      if (existing.quantity + 1 > acc.quantity) {
        return showToast(`Số lượng không được vượt quá tồn kho (${acc.quantity})`, 'warning');
      }
      setSelectedAccessories(
        selectedAccessories.map(sa =>
          !sa.isCustom && sa.sku === acc.sku && !sa.isFromDefaultBundle ? { ...sa, quantity: sa.quantity + 1 } : sa
        )
      );
    } else {
      setSelectedAccessories([
        ...selectedAccessories,
        {
          cartKey: acc.sku,
          sku: acc.sku,
          name: acc.name,
          quantity: 1,
          price: acc.price || 0,
          isGift: false,
          isFromDefaultBundle: false,
          isCustom: false
        }
      ]);
    }
    setAccSearchTerm('');
    setShowAccDropdown(false);
  };

  const handleAddCustomAccessory = (rawName = '') => {
    const cleanName = String(rawName || '').trim();
    const customKey = `CUSTOM-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setSelectedAccessories(prev => [
      ...prev,
      {
        cartKey: customKey,
        sku: 'NGOAI-KHO',
        name: cleanName,
        quantity: 1,
        price: 0,
        isGift: false,
        isFromDefaultBundle: false,
        isCustom: true
      }
    ]);
    setAccSearchTerm('');
    setShowAccDropdown(false);
  };

  const handleUpdateAccessory = (itemKey, key, value) => {
    setSelectedAccessories(prev =>
      prev
        .map(item => {
          const currentKey = item.cartKey || item.sku;
          if (currentKey === itemKey && !item.isFromDefaultBundle) {
            if (key === 'toggleType') return { ...item, isGift: !item.isGift };
            if (key === 'name') return { ...item, name: value };
            if (key === 'qty') {
              const newQty = item.quantity + value;
              if (!item.isCustom) {
                const maxQty = availableAccessories.find(a => a.sku === item.sku)?.quantity || 999;
                if (newQty > maxQty) {
                  showToast(`Số lượng không được vượt quá tồn kho (${maxQty})`, 'warning');
                  return item;
                }
              }
              return newQty > 0 ? { ...item, quantity: newQty } : null;
            }
            if (key === 'price') return { ...item, price: parseCurrency(value) || 0 };
          }
          return item;
        })
        .filter(Boolean)
    );
  };

  const handleRemoveDefaultGift = (sku) => {
    const itemToRemove = selectedAccessories.find(item => item.sku === sku && item.isFromDefaultBundle);
    setSelectedAccessories(prev => prev.filter(item => !(item.sku === sku && item.isFromDefaultBundle)));
    if (itemToRemove) {
      showToast(
        `Đã bỏ quà "${itemToRemove.name}" khỏi đơn (giá máy giữ nguyên, tự điều chỉnh giảm giá nếu cần)`,
        'info'
      );
    }
  };

  const handleRemoveAccessory = (itemKey) => {
    setSelectedAccessories(prev => prev.filter(item => !((item.cartKey || item.sku) === itemKey && !item.isFromDefaultBundle)));
  };

  // Handlers: Sạc kèm theo máy (0đ - BH theo máy)
  const handleSelectCharger = (acc) => {
    if (!acc || acc.quantity <= 0) return;
    setSelectedCharger({
      sku: acc.sku,
      name: acc.name,
      category: acc.category,
      quantity: acc.quantity,
      isCustom: false
    });
    setChargerSearchTerm('');
    setShowChargerDropdown(false);
  };

  const handleSelectCustomCharger = (rawName) => {
    const cleanName = (rawName || '').trim();
    if (!cleanName) return;
    setSelectedCharger({
      sku: null,
      name: cleanName,
      category: 'SAC',
      quantity: null,
      isCustom: true
    });
    setChargerSearchTerm('');
    setShowChargerDropdown(false);
  };

  const handleClearCharger = () => {
    setSelectedCharger(null);
    setChargerSearchTerm('');
    setShowChargerDropdown(false);
  };

  // Gift Modal logic
  const handleOpenGiftModal = () => {
    setTempGiftBundle(defaultGiftBundle.map(item => ({ ...item })));
    setModalSearchTerm('');
    setShowGiftModal(true);
  };

  const handleAddTempGift = (acc) => {
    const existing = tempGiftBundle.find(g => g.sku === acc.sku);
    if (existing) {
      setTempGiftBundle(tempGiftBundle.map(g => (g.sku === acc.sku ? { ...g, quantity: g.quantity + 1 } : g)));
    } else {
      setTempGiftBundle([...tempGiftBundle, { sku: acc.sku, name: acc.name, quantity: 1, price: acc.price || 0 }]);
    }
    setModalSearchTerm('');
  };

  const handleUpdateTempGift = (sku, field, value) => {
    setTempGiftBundle(prev =>
      prev
        .map(item => {
          if (item.sku === sku) {
            if (field === 'qty') return (Number(value) || 1) > 0 ? { ...item, quantity: Number(value) || 1 } : null;
            if (field === 'price') return { ...item, price: parseCurrency(value) || 0 };
          }
          return item;
        })
        .filter(Boolean)
    );
  };

  const handleRemoveTempGift = (sku) => setTempGiftBundle(prev => prev.filter(g => g.sku !== sku));

  const handleSaveGiftBundle = async () => {
    if (!requirePermission('ACCESSORY_MANAGE', showToast, 'Cài đặt bộ quà tặng mặc định')) return;
    setIsSavingGift(true);
    try {
      await apiPhuKien.saveDefaultGifts(JSON.stringify(tempGiftBundle));
      setDefaultGiftBundle(tempGiftBundle);
      defaultGiftBundleRef.current = tempGiftBundle;
      showToast('Đã lưu cấu hình bộ quà tặng', 'success');
      setShowGiftModal(false);
      if (scannedMachine) {
        applyDefaultGiftBundle(tempGiftBundle);
        showToast('Đã cập nhật lại bộ quà cho đơn hiện tại', 'info');
      }
    } catch {
      showToast('Lỗi khi lưu bộ quà tặng', 'danger');
    } finally {
      setIsSavingGift(false);
    }
  };

  const handleLookup = async (e) => {
    if (e) e.preventDefault();
    const query = searchTerm.trim();
    if (!query) return;

    setIsLoading(true);
    setScannedMachine(null);
    setMatchedMachines([]);
    setHasSearched(true);

    try {
      const searchRes = await apiBanHang.searchCandidates(query);
      const candidates = searchRes.data || [];

      if (candidates.length === 0) {
        showToast(`Không tìm thấy máy với từ khóa "${query}"`, 'warning');
      } else if (candidates.length === 1) {
        setScannedMachine(candidates[0]);
        setSearchTerm(candidates[0].serialKey);
      } else {
        setMatchedMachines(candidates);
      }
    } catch (err) {
      showToast(err.userMessage || err.message || 'Lỗi tra cứu máy', 'danger');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSelectCandidate = (machine) => {
    setScannedMachine(machine);
    setSearchTerm(machine.serialKey);
    setMatchedMachines([]);
  };

  const resetForm = () => {
    setScannedMachine(null);
    setMatchedMachines([]);
    setHasSearched(false);
    setSearchTerm('');
    setIsUpgraded(false);
    setUpgradeRamSku('');
    setUpgradeRamPrice('');
    setUpgradeSsdSku('');
    setUpgradeSsdPrice('');
    setSwapRamSku('');
    setSwapSsdSku('');
    setSelectedAccessories([]);
    setSelectedCharger(null);
    setChargerSearchTerm('');
    setShowChargerDropdown(false);
    setMatchedCrmCustomer(null);
    setFormData({
      saleDate: getTodayDateString(),
      salesperson: '',
      discount: '',
      finalPrice: '',
      saleRam: '',
      saleSsd: '',
      customer: '',
      customerPhone: '',
      warrantyOption: 'BH phần cứng 6 tháng',
      warrantyExpiry: '',
      customWarranty: '',
      saleNote: '',
      firstSource: 'TikTok',
      customFirstSource: '',
      lastSource: 'Trực tiếp / Vãng lai',
      customLastSource: '',
      customerType: 'Khách mua lần đầu',
      isStudent: 'Không',
      isShipping: false,
      isDelivered: false,
      deliveryDate: '',
      shippingCarrier: '',
      trackingCode: '',
      shippingAddress: '',
      depositAmount: '',
      codAmount: '',
    });
  };

  const handleSale = async () => {
    if (!requirePermission('SALE_MACHINE', showToast, 'Tạo đơn bán máy')) return;
    if (!isReady || !formData.customer.trim() || !formData.customerPhone.trim()) {
      showToast('Vui lòng nhập đầy đủ thông tin Khách hàng và Số điện thoại', 'danger');
      return;
    }

    const cleanPhone = normalizePhoneInput(formData.customerPhone);
    if (!isValidVietnamPhone(cleanPhone)) {
      showToast('Số điện thoại không hợp lệ (Vui lòng nhập 10 chữ số, bắt đầu bằng 03, 05, 07, 08, 09)', 'danger');
      return;
    }

    if (isExternalWarranty(formData.warrantyOption) && (!formData.warrantyExpiry || !formData.warrantyExpiry.trim())) {
      showToast(`Vui lòng chọn ngày hết hạn cho gói ${formData.warrantyOption}`, 'danger');
      return;
    }

    if (formData.warrantyOption === 'Khác' && (!formData.customWarranty || !formData.customWarranty.trim())) {
      showToast('Vui lòng nhập chi tiết gói bảo hành khác', 'danger');
      return;
    }

    const depositNum = formData.isShipping ? (Number(parseCurrency(formData.depositAmount)) || 0) : 0;
    const codNum = formData.isShipping ? Math.max(0, grandTotal - depositNum) : 0;

    if (formData.isShipping) {
      if (!formData.shippingAddress || !formData.shippingAddress.trim()) {
        showToast('Vui lòng nhập địa chỉ nhận hàng cho đơn gửi ship', 'danger');
        return;
      }
      if (depositNum < 0 || depositNum > grandTotal) {
        showToast('Tiền đặt cọc không hợp lệ hoặc vượt quá tổng thanh toán của đơn hàng', 'danger');
        return;
      }
      if (formData.isDelivered) {
        const delivStr = (formData.deliveryDate || getTodayDateString()).slice(0, 10);
        const saleStr = (formData.saleDate || getTodayDateString()).slice(0, 10);
        if (delivStr < saleStr) {
          showToast('Ngày khách nhận hàng không được nhỏ hơn ngày xuất bán', 'danger');
          return;
        }
      }
    }

    if (!selectedCharger && chargerSearchTerm.trim()) {
      showToast(
        'Bạn đang gõ tên sạc kèm theo máy nhưng chưa chọn. Vui lòng chọn trong danh sách, bấm "Dùng sạc ngoài kho", hoặc xóa ô tìm kiếm sạc.',
        'warning'
      );
      return;
    }

    const emptyCustomAcc = selectedAccessories.find(sa => sa.isCustom && !(sa.name || '').trim());
    if (emptyCustomAcc) {
      showToast('Vui lòng nhập đầy đủ tên cho phụ kiện ngoài kho', 'danger');
      return;
    }

    if (selectedCharger && !selectedCharger.isCustom && selectedCharger.sku) {
      const sameSkuInAccessories = selectedAccessories
        .filter(sa => sa.sku === selectedCharger.sku)
        .reduce((sum, sa) => sum + (Number(sa.quantity) || 1), 0);
      const stockItem =
        allAccessories.find(a => a.sku === selectedCharger.sku) ||
        availableAccessories.find(a => a.sku === selectedCharger.sku);
      if (stockItem && sameSkuInAccessories + 1 > stockItem.quantity) {
        showToast(
          `Tổng số lượng xuất cho "${selectedCharger.name}" (${sameSkuInAccessories + 1}) vượt quá tồn kho (${stockItem.quantity})`,
          'warning'
        );
        return;
      }
    }

    const confirmMsg =
      `Xác nhận bán máy ${scannedMachine.serialKey}?\n` +
      `=> Tổng thanh toán: ${formatCurrency(grandTotal)}đ`;

    if (!(await confirm(confirmMsg))) return;

    setIsLoading(true);
    try {
      const requestId = crypto.randomUUID ? crypto.randomUUID() : Date.now().toString();

      const finalAccessories = selectedAccessories.map(sa => ({
        sku: sa.isCustom ? 'NGOAI-KHO' : sa.sku,
        isCustom: !!sa.isCustom,
        name: (sa.name || '').trim(),
        quantity: sa.quantity,
        isGift: sa.isGift !== false,
        price: sa.isGift ? 0 : (Number(sa.price) || 0)
      }));

      const upgradeNoteParts = [];
      const machineWarrantyStr =
        isExternalWarranty(formData.warrantyOption)
          ? formData.warrantyOption
          : formData.warrantyOption === 'Khác'
            ? formData.customWarranty
            : formData.warrantyOption;

      if (isUpgraded && upgradeRamSku) {
        const ramPart =
          availableParts.find(p => p.sku === upgradeRamSku) ||
          availableAccessories.find(a => a.sku === upgradeRamSku);
        if (ramPart) {
          finalAccessories.push({
            sku: ramPart.sku,
            name: `Nâng cấp RAM: ${ramPart.name}`,
            quantity: 1,
            isGift: false,
            isUpgrade: true,
            price: upgradeRamPriceNum,
            warrantyPeriod: machineWarrantyStr,
            warrantyNote: 'Bảo hành theo máy'
          });
        }
      }
      if (isUpgraded && formData.saleRam) {
        let ramStr = `RAM: ${formData.saleRam}`;
        if (upgradeRamPriceNum > 0) ramStr += ` (+${formatCurrency(upgradeRamPriceNum)}đ)`;
        upgradeNoteParts.push(ramStr);
      }

      if (isUpgraded && upgradeSsdSku) {
        const ssdPart =
          availableParts.find(p => p.sku === upgradeSsdSku) ||
          availableAccessories.find(a => a.sku === upgradeSsdSku);
        if (ssdPart) {
          finalAccessories.push({
            sku: ssdPart.sku,
            name: `Nâng cấp SSD: ${ssdPart.name}`,
            quantity: 1,
            isGift: false,
            isUpgrade: true,
            price: upgradeSsdPriceNum,
            warrantyPeriod: machineWarrantyStr,
            warrantyNote: 'Bảo hành theo máy'
          });
        }
      }
      if (isUpgraded && formData.saleSsd) {
        let ssdStr = `SSD: ${formData.saleSsd}`;
        if (upgradeSsdPriceNum > 0) ssdStr += ` (+${formatCurrency(upgradeSsdPriceNum)}đ)`;
        upgradeNoteParts.push(ssdStr);
      }

      const generatedUpgradeNote =
        upgradeNoteParts.length > 0
          ? upgradeNoteParts.join(' | ') + (machineWarrantyStr ? ` [BH theo máy: ${machineWarrantyStr}]` : '')
          : null;

      const effectiveWarrantyPeriod =
        isExternalWarranty(formData.warrantyOption)
          ? formData.warrantyOption
          : formData.warrantyOption === 'Khác'
            ? formData.customWarranty
            : formData.warrantyOption;

      let calculatedWarrantyExpiry = null;
      if (isExternalWarranty(formData.warrantyOption)) {
        calculatedWarrantyExpiry = formData.warrantyExpiry || null;
      } else if (formData.isShipping && !formData.isDelivered) {
        calculatedWarrantyExpiry = null;
      } else {
        const baseDate =
          formData.isShipping && formData.isDelivered
            ? formData.deliveryDate || formData.saleDate
            : formData.saleDate;
        calculatedWarrantyExpiry = tinhNgayHetHanBaoHanh(baseDate, effectiveWarrantyPeriod) || null;
      }

      const swapParts = [];
      if (isUpgraded && swapRamSku) {
        swapParts.push({
          sku: swapRamSku,
          quantity: 1,
          note: `Thu hồi RAM tháo máy: ${defaultSpecs.ram || 'Gốc'}`
        });
      }
      if (isUpgraded && swapSsdSku) {
        swapParts.push({
          sku: swapSsdSku,
          quantity: 1,
          note: `Thu hồi SSD tháo máy: ${defaultSpecs.ssd || 'Gốc'}`
        });
      }

      const isStudentBool =
        formData.isStudent === true ||
        String(formData.isStudent).toLowerCase() === 'có' ||
        String(formData.isStudent) === '1' ||
        String(formData.isStudent).toLowerCase().includes('sinh viên');

      const prodFullName = scannedMachine.sourceModelText || scannedMachine.modelName || '';
      const effectiveRam = (formData.saleRam || scannedMachine.ram || '').trim();
      const effectiveSsd = (formData.saleSsd || scannedMachine.ssd || '').trim();
      const prodSummary = [
        scannedMachine.cpuCode || scannedMachine.cpu,
        effectiveRam ? (effectiveRam.toUpperCase().startsWith('RAM') ? effectiveRam : 'RAM ' + effectiveRam) : '',
        effectiveSsd ? (effectiveSsd.toUpperCase().startsWith('SSD') ? effectiveSsd : 'SSD ' + effectiveSsd) : '',
        scannedMachine.gpuCode || scannedMachine.gpu,
        scannedMachine.screenSize
      ].filter(Boolean).join(' | ');

      const negotiatedGross = parseCurrency(formData.finalPrice) || scannedMachine.salePrice || 0;

      const res = await apiBanHang.submitSale(
        {
          serial: scannedMachine.serialKey,
          grossRevenue: negotiatedGross,
          finalPrice: grandTotal,
          salesperson: formData.salesperson,
          saleDate: formData.saleDate,
          discount: Number(discountNum) || 0,
          saleRam: formData.saleRam,
          saleSsd: formData.saleSsd,
          upgradeNote: generatedUpgradeNote,
          customerName: formData.customer.trim(),
          customerPhone: cleanPhone,
          productFullName: prodFullName,
          productSummary: prodSummary,
          isShipping: formData.isShipping,
          isDelivered: formData.isShipping ? formData.isDelivered : true,
          deliveryDate: formData.isShipping
            ? formData.isDelivered
              ? formData.deliveryDate || getTodayDateString()
              : null
            : formData.saleDate?.slice(0, 10) || null,
          shippingCarrier: formData.isShipping ? (formData.shippingCarrier?.trim() || null) : null,
          trackingCode: formData.isShipping ? (formData.trackingCode?.trim() || null) : null,
          shippingAddress: formData.isShipping ? (formData.shippingAddress?.trim() || null) : null,
          depositAmount: depositNum,
          codAmount: codNum,
          warrantyPeriod: effectiveWarrantyPeriod,
          warrantyExpiry: calculatedWarrantyExpiry,
          saleNote: formData.saleNote,
          firstSource:
            formData.firstSource === 'Khác' && formData.customFirstSource.trim()
              ? formData.customFirstSource.trim()
              : formData.firstSource,
          lastSource:
            formData.lastSource === 'Khác' && formData.customLastSource.trim()
              ? formData.customLastSource.trim()
              : formData.lastSource,
          customerType: formData.customerType,
          isStudent: isStudentBool,
          chargerName: selectedCharger ? selectedCharger.name : null,
          chargerSku: selectedCharger && !selectedCharger.isCustom ? selectedCharger.sku : null,
          accessories: finalAccessories,
          swapParts: swapParts
        },
        requestId
      );

      const invoiceCode = res?.data?.sourceReference || res?.data?.orderCode || '';
      const orderSummaryForPrint = {
        orderCode: invoiceCode,
        cycleId: res?.data?.cycleId || scannedMachine.cycleId,
        serialKey: scannedMachine.serialKey,
        productFullName: prodFullName,
        productSummary: prodSummary,
        customerName: formData.customer.trim(),
        customerPhone: cleanPhone,
        salesperson: formData.salesperson,
        saleDate: formData.saleDate,
        finalPrice: grandTotal,
        discount: Number(discountNum) || 0,
        grossRevenue: negotiatedGross,
        warrantyPeriod: effectiveWarrantyPeriod,
        warrantyExpiry: calculatedWarrantyExpiry,
        isShipping: formData.isShipping,
        isDelivered: formData.isShipping ? formData.isDelivered : true,
        deliveryDate: formData.isShipping ? formData.deliveryDate : null,
        shippingCarrier: formData.isShipping ? (formData.shippingCarrier?.trim() || null) : null,
        trackingCode: formData.isShipping ? (formData.trackingCode?.trim() || null) : null,
        shippingAddress: formData.isShipping ? (formData.shippingAddress?.trim() || null) : null,
        depositAmount: depositNum,
        codAmount: codNum,
        upgradeNote: generatedUpgradeNote,
        chargerName: selectedCharger ? selectedCharger.name : null,
        chargerSku: selectedCharger && !selectedCharger.isCustom ? selectedCharger.sku : null,
        accessories: finalAccessories,
        brandName: scannedMachine.brandName || scannedMachine.brand || '',
        defaultSalePrice: scannedMachine.salePrice || 0
      };
      setSaleSuccessOrder(orderSummaryForPrint);

      const successMsg =
        formData.isShipping && !formData.isDelivered
          ? invoiceCode
            ? `Tạo đơn ship thành công! Mã đơn: ${invoiceCode} (Trạng thái: Chờ giao hàng)`
            : 'Tạo đơn ship thành công (Chờ giao hàng)!'
          : invoiceCode
            ? `Giao dịch bán thành công! Mã hóa đơn: ${invoiceCode}`
            : 'Giao dịch bán thành công!';
      showToast(successMsg, 'success');
      resetForm();
      fetchData();
    } catch (err) {
      showToast(err.userMessage || err.message || 'Lỗi xử lý giao dịch', 'danger');
    } finally {
      setIsLoading(false);
    }
  };

  return {
    // States
    searchTerm,
    setSearchTerm,
    scannedMachine,
    matchedMachines,
     setMatchedMachines,
    isLoading,
    hasSearched,
    formData,
    isUpgraded,
    setIsUpgraded,
    defaultSpecs,
    availableAccessories,
    allAccessories,
    selectedAccessories,
    selectedCharger,
    chargerSearchTerm,
    setChargerSearchTerm,
    showChargerDropdown,
    setShowChargerDropdown,
    accSearchTerm,
    setAccSearchTerm,
    showAccDropdown,
    setShowAccDropdown,
    showGiftModal,
    setShowGiftModal,
    tempGiftBundle,
    modalSearchTerm,
    setModalSearchTerm,
    isSavingGift,
    availableParts,
    upgradeRamSku,
    setUpgradeRamSku,
    upgradeRamPrice,
    setUpgradeRamPrice,
    upgradeSsdSku,
    setUpgradeSsdSku,
    upgradeSsdPrice,
    setUpgradeSsdPrice,
    swapRamSku,
    setSwapRamSku,
    swapSsdSku,
    setSwapSsdSku,
    matchedCrmCustomer,
    saleSuccessOrder,
    setSaleSuccessOrder,
    fetchData,

    // Computed
    isReady,
    giftAccessories,
    paidAccessories,
    grandTotal,

    // Handlers
    handleFormChange,
    applyDefaultGiftBundle,
    handleSelectAccessory,
    handleAddCustomAccessory,
    handleUpdateAccessory,
    handleRemoveDefaultGift,
    handleRemoveAccessory,
    handleSelectCharger,
    handleSelectCustomCharger,
    handleClearCharger,
    handleOpenGiftModal,
    handleAddTempGift,
    handleUpdateTempGift,
    handleRemoveTempGift,
    handleSaveGiftBundle,
    handleLookup,
    handleSelectCandidate,
    resetForm,
    handleSale
  };
}

