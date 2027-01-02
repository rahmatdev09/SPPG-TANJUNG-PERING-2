import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import {
  getFirestore,
  collection,
  onSnapshot,
  doc,
  deleteField,
  getDoc,
  getDocs,
  query,
  where,
  orderBy,
  limit,
  writeBatch,
  runTransaction,
  setDoc as firestoreSetDoc,
  deleteDoc as firestoreDeleteDoc,
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithCredential,
  getAdditionalUserInfo,
  reauthenticateWithPopup,
  signOut,
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import {
  auth as controlAuth,
  db as controlDb,
  accountCollection as controlAccountCollection,
} from "./landing-page/firebase.js";

const firebaseConfig = {
  apiKey: "AIzaSyBmVv0d5rsBOF5tUau3LuRF-LasmgYNbXE",
  authDomain: "sppg-tanjung-pering-2.firebaseapp.com",
  projectId: "sppg-tanjung-pering-2",
  storageBucket: "sppg-tanjung-pering-2.firebasestorage.app",
  messagingSenderId: "871982906822",
  appId: "1:871982906822:web:0cefb8dc71c1e09d5706c7",
  measurementId: "G-9RLD44C7HZ",
};
const SPP_DRIVE_FOLDER_ID = "1FDdyffOW3IPyufzb2gu_jAgNb2yXlrJD";
const MENU_PORTION_DRIVE_FOLDER_ID = "1f5-yqclNBzbzriwLiSS0zPMhVP2xjujw";
const DOCUMENTS_DRIVE_FOLDER_ID = "1GdpX8IAHraDrh75ZFa9hNAu_nJckc0C4";
const DOCUMENTS_DRIVE_FOLDER_URL = `https://drive.google.com/drive/folders/${DOCUMENTS_DRIVE_FOLDER_ID}`;
const ADMIN_BERITA_ACARA_DRIVE_FOLDER_ID = "11dOs61u1hCt_0W3TxVg1SwLP3rLpfbVa";
const ARRIVAL_PHOTOS_DRIVE_FOLDER_ID = "1mtvoC6dybMXGyFbDKrDvpi8D4JPM6qQs";
const GOOGLE_DRIVE_OAUTH_CLIENT_ID =
  "871982906822-7r840tdtsmfbqd4k307se4psfafcv2hu.apps.googleusercontent.com";
const primaryApp = getApps().find((candidate) => candidate.name === "[DEFAULT]")
  || initializeApp(firebaseConfig);
const primaryDb = getFirestore(primaryApp);
const primaryAuth = getAuth(primaryApp);
const primaryGoogleProvider = new GoogleAuthProvider();
primaryGoogleProvider.addScope("https://www.googleapis.com/auth/drive");
const controlGoogleProvider = new GoogleAuthProvider();
controlGoogleProvider.addScope("https://www.googleapis.com/auth/drive");
let db = primaryDb;
let auth = primaryAuth;
let googleProvider = primaryGoogleProvider;
let activeFirebaseMode = "primary";
let activeTenantAccount = null;
let pendingTenantAccount = null;
let activeAuthUnsubscribe = null;
window.firebaseConfigInfo = { ...firebaseConfig };
window.getKitchenSettingsStorageKey = () => {
  const projectId = String(window.firebaseConfigInfo?.projectId || firebaseConfig.projectId);
  return projectId === firebaseConfig.projectId ? "mbgKitchenSettings" : `mbgKitchenSettings:${projectId}`;
};
const legacyDummyBarangIds = new Set(["b1", "b2", "b3", "b4"]);

const DASHBOARD_AUDIT_COLLECTIONS = new Set([
  "pms", "menus", "purchase_orders", "inventory_items", "suppliers",
  "payment_letters", "documents", "mbg_items", "operational_items",
  "master_items", "school_meal_receipts", "pm_daily_history", "attendance_divisions",
]);

function auditValue(value) {
  if (value === undefined) return "(belum ada)";
  if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) return `${value.length} item`;
  if (typeof value === "object") return "Objek diperbarui";
  return String(value);
}

function auditActor() {
  return {
    email: normalizeAccountEmail(window.appState?.user?.email || ""),
    name: String(window.appState?.user?.displayName || window.appState?.user?.name || window.appState?.user?.email || "Pelaku belum tercatat"),
  };
}

async function writeDashboardAudit(collectionName, recordId, action, before = {}, after = {}) {
  if (!DASHBOARD_AUDIT_COLLECTIONS.has(collectionName)) return;
  try {
    const actor = auditActor();
    const fields = [...new Set([...Object.keys(before || {}), ...Object.keys(after || {})])]
      .filter((key) => !["createdAt", "updatedAt", "createdBy", "updatedBy", "photoDataUrl", "attachments", "stockHistory"].includes(key))
      .filter((key) => JSON.stringify(before?.[key]) !== JSON.stringify(after?.[key]))
      .slice(0, 12)
      .map((key) => ({ field: key, before: auditValue(before?.[key]), after: auditValue(after?.[key]) }));
    const ref = doc(collection(db, "audit_logs"));
    const targetName = after?.nama || after?.namaMenu || after?.number || after?.nomor || after?.name || before?.nama || before?.namaMenu || before?.number || before?.nomor || before?.name || "";
    await firestoreSetDoc(ref, {
      module: collectionName,
      recordId: String(recordId || ""),
      targetName: String(targetName),
      action,
      actorEmail: actor.email,
      actorName: actor.name,
      changes: fields,
      createdAt: new Date().toISOString(),
    });
  } catch (error) {
    console.warn("Jejak perubahan tidak tersimpan:", error);
  }
}

async function setDoc(ref, data, options) {
  const collectionName = ref?.parent?.id || "";
  let before = {};
  if (DASHBOARD_AUDIT_COLLECTIONS.has(collectionName)) {
    try {
      const snapshot = await getDoc(ref);
      if (snapshot.exists()) before = snapshot.data();
    } catch (error) {
      console.warn("Nilai sebelum perubahan tidak dapat dibaca untuk audit:", error);
    }
  }
  const auditActorData = auditActor();
  const savedData = DASHBOARD_AUDIT_COLLECTIONS.has(collectionName)
    ? { ...data, updatedByEmail: auditActorData.email, updatedByName: auditActorData.name }
    : data;
  await firestoreSetDoc(ref, savedData, options);
  if (DASHBOARD_AUDIT_COLLECTIONS.has(collectionName)) {
    const after = options?.merge ? { ...before, ...savedData } : savedData;
    await writeDashboardAudit(collectionName, ref.id, Object.keys(before).length ? "ubah" : "tambah", before, after);
  }
}

async function deleteDoc(ref) {
  const collectionName = ref?.parent?.id || "";
  let before = {};
  if (DASHBOARD_AUDIT_COLLECTIONS.has(collectionName)) {
    try {
      const snapshot = await getDoc(ref);
      if (snapshot.exists()) before = snapshot.data();
    } catch (error) {
      console.warn("Data sebelum penghapusan tidak dapat dibaca untuk audit:", error);
    }
  }
  await firestoreDeleteDoc(ref);
  if (DASHBOARD_AUDIT_COLLECTIONS.has(collectionName) && Object.keys(before).length)
    await writeDashboardAudit(collectionName, ref.id, "hapus", before, {});
}

window.appState = {
  barang: [],
  barangOperasional: [],
  barangOperasionalLoaded: false,
  barangOperasionalError: "",
  barangPage: 1,
  barangPageSize: 10,
  barangFilterKey: "",
  masterBarang: [],
  masterBarangLoaded: false,
  masterBarangError: "",
  masterBarangPage: 1,
  masterBarangPageSize: 10,
  masterBarangFilterKey: "",
  inventoryItems: [],
  inventoryLoaded: false,
  kitchenSettings: null,
  attendanceConfig: null,
  suppliers: [],
  suppliersLoaded: false,
  suppliersError: "",
  menus: [],
  menusLoaded: false,
  purchaseOrders: [],
  purchaseOrdersLoaded: false,
  purchaseOrdersError: "",
  limbah: [],
  limbahLoaded: false,
  limbahPage: 1,
  limbahPageSize: 10,
  sppLetters: [],
  sppLettersLoaded: false,
  menuPage: 1,
  menuPageSize: 10,
  users: [],
  usersLoaded: false,
  userPage: 1,
  userPageSize: 10,
  access: null,
  pms: [],
  pmsLoaded: false,
  pmsError: "",
  pmDailyHistory: [],
  pmDailyHistoryLoaded: false,
  pmDailyHistoryError: "",
  schoolDeliveryRecords: [],
  schoolDeliveryRecordsLoaded: false,
  schoolDeliveryRecordsError: "",
  schoolDeliveryHistoryPage: 1,
  schoolDeliveryPreviewUrl: null,
  attendanceVolunteers: [],
  attendanceDrivers: [],
  attendanceDriversLoaded: false,
  attendanceDivisions: [],
  drivers: [],
  driversLoaded: false,
  driversError: "",
  attendanceRecords: [],
  attendanceReplacements: [],
  attendanceReplacementsLoaded: false,
  attendanceLoaded: false,
  attendanceCollectionsLoaded: [],
  attendanceHistoryDivisionFilter: "",
  attendanceHistoryFromDate: "",
  attendanceHistoryToDate: "",
  dokumen: [],
  user: null,
  pendingDelete: null,
  dashboardChart: null,
  pmMap: null,
  pmMapMarkers: null,
  pmMapMarkerById: {},
  pmMapSearchResults: [],
  pmRouteMetrics: null,
  pmRouteLoadingKey: null,
  driveAccessToken: null,
  driveQuota: null,
  pendingDriveDelete: null,
  drivePage: 1,
  drivePageSize: 10,
  driveLayout: "list",
  driveCurrentFolderId: "1GdpX8IAHraDrh75ZFa9hNAu_nJckc0C4",
  driveCurrentFolderName: "",
  driveFolderStack: [],
  drivePreviewUrl: null,
  driveLoaded: false,
  dashboardLoaded: false,
  dashboardAuditLogs: [],
  dashboardAuditLoaded: false,
  dashboardSync: { sources: {}, errors: {}, lastRemoteSyncAt: null },
};

let deferredPrompt = null;
let adminArrivalPhotoPreviewUrl = null;
let menuPhotoDataUrl = "";
let menuPhotoSizeBytes = 0;
let menuPhotoRemoved = false;
let menuPhotoProcessing = false;
let menuPhotoRequestVersion = 0;
let menuSmallPhotoDataUrl = "";
let menuSmallPhotoSizeBytes = 0;
let menuSmallPhotoRemoved = false;
let menuSmallPhotoProcessing = false;
let menuSmallPhotoRequestVersion = 0;
let purchaseOrderPortionPhotos = {
  besar: { dataUrl: "", sizeBytes: 0, removed: false, processing: false, requestVersion: 0 },
  kecil: { dataUrl: "", sizeBytes: 0, removed: false, processing: false, requestVersion: 0 },
};
let limbahPhotos = [];
let limbahPhotoRequestVersion = 0;
let sppProductPhotoLayouts = [];
let sppInvoicePhotos = [];
let sppProductPhotoLayout = 1;
let sppDatabaseProductPhotos = [];
let sppDatabasePhotoLoadVersion = 0;
let sppEditingLetterId = "";
let sppNewLetterRef = null;
let sppNewLetterNumber = "";
let sppNewLetterNumberDate = "";
let purchaseOrderShareBlob = null;
let purchaseOrderShareOrder = null;
let purchaseOrderShareObjectUrl = "";
let purchaseOrderShareFilename = "";
let menuPosterBlob = null;
let menuPosterObjectUrl = "";
let menuPosterFilename = "menu-harian.png";
let menuPosterCurrentMenu = null;
let menuPosterPreviewZoom = 1;
let menuPosterPhotoAdjust = {
  besar: { zoom: 1, x: 0, y: 0 },
  kecil: { zoom: 1, x: 0, y: 0 },
};
let menuPosterPhotoCache = { key: "", besar: null, kecil: null };
let menuPosterPhotoPreviewUrls = { besar: "", kecil: "" };
let menuPosterPointers = new Map();
let menuPosterGesture = null;
let menuPosterRenderTimer = 0;
let salaryReceiptDraftRef = null;
let outgoingLetterDraftRef = null;
const ADMIN_ARRIVAL_PAGE_SIZE = 10;
let adminArrivalVisibleCount = ADMIN_ARRIVAL_PAGE_SIZE;
let adminArrivalFilterKey = "";
let adminArrivalObserver = null;
let firestoreListenersStarted = false;
let authValidationVersion = 0;
let accessDeniedNotice = false;
let accountMonitorUnsubscribe = null;

const paymentLetterNumberCodes = {
  surat_permintaan_pembayaran: "SPP",
  surat_keluar: "SK",
  bast_ompreng: "BAST",
  salary_receipt: "KWT",
};

function getPaymentLetterNumber(type, ref) {
  if (type === "surat_permintaan_pembayaran")
    return getNextSppLetterNumberPreview(
      document.getElementById("sppLetterDate")?.value || getLocalDateString(),
    );
  const code = paymentLetterNumberCodes[type] || "SURAT";
  const year = getLocalDateString().slice(0, 4);
  return `${year}/${code}/SPPG/${ref.id}`;
}

const romanMonths = [
  "I",
  "II",
  "III",
  "IV",
  "V",
  "VI",
  "VII",
  "VIII",
  "IX",
  "X",
  "XI",
  "XII",
];

function getSppNumberDateParts(dateValue) {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(String(dateValue || ""));
  const month = match ? Number(match[2]) : 0;
  if (!match || month < 1 || month > 12)
    throw new Error("Tanggal surat SPP tidak valid untuk nomor surat.");
  return { year: match[1], romanMonth: romanMonths[month - 1] };
}

function getSppLetterYear(letter) {
  const dateValue = letter.date || letter.createdAt;
  if (typeof dateValue === "string") return dateValue.slice(0, 4);
  if (dateValue && typeof dateValue.toDate === "function")
    return String(dateValue.toDate().getFullYear());
  return "";
}

function getSppNumberSerialBaseline(year) {
  const yearLetters = (window.appState.sppLetters || []).filter(
    (letter) =>
      letter.type === "surat_permintaan_pembayaran" &&
      getSppLetterYear(letter) === year,
  );
  const numberPattern =
    /^(\d+)\/SPP\/TJGPRG2\/(?:I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII)\/(\d{4})$/;
  const maxExistingNumber = yearLetters.reduce((maximum, letter) => {
    const match = numberPattern.exec(String(letter.number || "").trim());
    return match && match[2] === year
      ? Math.max(maximum, Number(match[1]))
      : maximum;
  }, 0);
  return Math.max(yearLetters.length, maxExistingNumber);
}

function formatSppLetterNumber(sequence, dateParts) {
  return `${String(sequence).padStart(3, "0")}/SPP/TJGPRG2/${dateParts.romanMonth}/${dateParts.year}`;
}

function getNextSppLetterNumberPreview(dateValue) {
  const dateParts = getSppNumberDateParts(dateValue);
  return formatSppLetterNumber(
    getSppNumberSerialBaseline(dateParts.year) + 1,
    dateParts,
  );
}

async function reserveSppLetterNumber(dateValue) {
  if (!window.appState.sppLettersLoaded)
    throw new Error("Data surat SPP masih dimuat. Coba simpan kembali sebentar lagi.");
  const dateParts = getSppNumberDateParts(dateValue);
  const initialSequence = getSppNumberSerialBaseline(dateParts.year);
  // Keep the sequence document under payment_letters to reuse its Firestore rules.
  const counterRef = doc(
    db,
    "payment_letters",
    `__spp_sequence_${dateParts.year}`,
  );
  const sequence = await runTransaction(db, async (transaction) => {
    const counterSnapshot = await transaction.get(counterRef);
    const lastSequence = Number(counterSnapshot.data()?.lastSequence || 0);
    const nextSequence = Math.max(lastSequence, initialSequence) + 1;
    transaction.set(counterRef, {
      type: "__number_sequence",
      documentType: "surat_permintaan_pembayaran",
      year: dateParts.year,
      lastSequence: nextSequence,
      updatedAt: new Date().toISOString(),
    });
    return nextSequence;
  });
  return formatSppLetterNumber(sequence, dateParts);
}

function createPaymentLetterDraft(type) {
  const ref = doc(collection(db, "payment_letters"));
  return {
    ref,
    number: getPaymentLetterNumber(type, ref),
  };
}

const USER_ROLES = {
  SUPER_ADMIN: "super_admin",
  LOGISTICS: "admin_logistik",
  NUTRITIONIST: "ahli_gizi",
  ACCOUNTANT: "akuntan",
  SPPG_PIC: "pic_sppg",
  SPPG_HEAD: "kepala_sppg",
  ASLAP: "aslap",
  VOLUNTEER: "relawan",
  DRIVER: "driver",
  SCHOOL_PIC: "pic_sekolah",
};
const DESIGNATED_SUPER_ADMIN_EMAIL = "rahmatdev09@gmail.com";

function getRoleLabel(role = window.appState.access?.role) {
  return {
    [USER_ROLES.SUPER_ADMIN]: "Super Admin",
    [USER_ROLES.LOGISTICS]: "Admin",
    [USER_ROLES.NUTRITIONIST]: "Ahli Gizi",
    [USER_ROLES.ACCOUNTANT]: "Akuntan",
    [USER_ROLES.SPPG_PIC]: "PIC SPPG",
    [USER_ROLES.SPPG_HEAD]: "Kepala SPPG",
    [USER_ROLES.ASLAP]: "Aslap",
    [USER_ROLES.VOLUNTEER]: "Relawan",
    [USER_ROLES.DRIVER]: "Driver",
    [USER_ROLES.SCHOOL_PIC]: "PIC Sekolah",
  }[role] || "Pengguna";
}

function isAdminRole(role = window.appState.access?.role) {
  return [USER_ROLES.SUPER_ADMIN, USER_ROLES.LOGISTICS, USER_ROLES.ASLAP, USER_ROLES.SPPG_HEAD].includes(role);
}

function canApproveFinalBarang(role = window.appState.access?.role) {
  return [USER_ROLES.SUPER_ADMIN, USER_ROLES.LOGISTICS, USER_ROLES.ASLAP, USER_ROLES.SPPG_HEAD, USER_ROLES.ACCOUNTANT].includes(role);
}

function canEditPM() {
  return isAdminRole();
}

function canEditOperationalData() {
  return isAdminRole();
}

function requireEditPermission(message = "Role Anda hanya dapat melihat data ini") {
  if (isAdminRole()) return true;
  showToast(message, "error");
  return false;
}

function getRoleAllowedPages(role) {
  const pages = {
    [USER_ROLES.SUPER_ADMIN]: ["*"],
    [USER_ROLES.LOGISTICS]: ["*"],
    [USER_ROLES.ASLAP]: ["*"],
    [USER_ROLES.NUTRITIONIST]: ["index.html", "barang.html", "stok.html", "menu.html", "referensi-menu.html", "limbah.html", "pm.html", "distribusi.html", "dokumen.html", "tentang.html"],
    [USER_ROLES.ACCOUNTANT]: ["index.html", "barang.html", "master-barang.html", "stok.html", "limbah.html", "pm.html", "distribusi.html", "dokumen.html", "surat.html", "referensi-menu.html", "tentang.html"],
    [USER_ROLES.SPPG_PIC]: ["index.html", "pm.html", "distribusi.html", "dokumen.html", "surat.html", "tentang.html"],
    [USER_ROLES.SPPG_HEAD]: ["*"],
    [USER_ROLES.SCHOOL_PIC]: ["pic-sekolah.html"],
  };
  return pages[role] || [];
}

function isOperationalPage() {
  return new URLSearchParams(location.search).get("jenis") === "operasional";
}

function isMasterBarangPage() {
  return (location.pathname.split("/").pop() || "") === "master-barang.html";
}

function getCurrentBarangItems() {
  return isOperationalPage()
    ? window.appState.barangOperasional
    : window.appState.barang;
}

function getCurrentBarangCollection() {
  return isOperationalPage() ? "operational_items" : "mbg_items";
}

function normalizeAccountEmail(email) {
  return String(email || "")
    .trim()
    .toLowerCase();
}

function normalizeAccountEmailList(value) {
  const entries = Array.isArray(value) ? value : String(value || "").split(/[;,\n\r]+/);
  return [...new Set(entries.map(normalizeAccountEmail).filter(Boolean))];
}

async function getAccountAccess(email) {
  const normalizedEmail = normalizeAccountEmail(email);
  if (!normalizedEmail) return null;
  const accountSnapshot = await getDoc(doc(db, "app_users", normalizedEmail));
  if (!accountSnapshot.exists()) {
    return normalizedEmail === DESIGNATED_SUPER_ADMIN_EMAIL
      ? {
          email: normalizedEmail,
          displayName: "Super Admin",
          role: USER_ROLES.SUPER_ADMIN,
          active: true,
        }
      : null;
  }
  const account = { email: normalizedEmail, ...accountSnapshot.data() };
  return normalizedEmail === DESIGNATED_SUPER_ADMIN_EMAIL
    ? { ...account, role: USER_ROLES.SUPER_ADMIN, active: true }
    : account;
}

function isSuperAdmin() {
  return (
    [USER_ROLES.SUPER_ADMIN, USER_ROLES.ASLAP, USER_ROLES.SPPG_HEAD].includes(window.appState.access?.role) &&
    window.appState.access?.active === true
  );
}

function canUseCurrentPage(role) {
  const page = location.pathname.split("/").pop() || "index.html";
  if (role === USER_ROLES.SCHOOL_PIC) return page === "pic-sekolah.html";
  if (
    page === "menu.html" &&
    [USER_ROLES.SUPER_ADMIN, USER_ROLES.ASLAP].includes(role)
  )
    return true;
  if (page === "barang.html" && isOperationalPage()) return role === USER_ROLES.ACCOUNTANT || isAdminRole(role);
  const allowed = getRoleAllowedPages(role);
  if (!allowed.includes("*") && !allowed.includes(page)) return false;
  return isAdminRole(role) || role === USER_ROLES.NUTRITIONIST || role === USER_ROLES.ACCOUNTANT;
}

function renderAccessGate({
  checking = false,
  denied = false,
  restricted = false,
  premiumRequired = false,
} = {}) {
  let gate = document.getElementById("accountAccessGate");
  if (!gate) {
    gate = document.createElement("div");
    gate.id = "accountAccessGate";
    gate.className =
      "fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-5";
    document.body.appendChild(gate);
  }
  gate.classList.remove("hidden");
  gate.innerHTML = `
    <section class="w-full max-w-md rounded-3xl bg-white p-7 shadow-2xl text-center">
      <div class="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl ${denied || restricted ? "bg-rose-100 text-rose-600" : "bg-sky-100 text-sky-600"}">
        <i class="fa-solid ${checking ? "fa-spinner fa-spin" : denied || restricted || premiumRequired ? "fa-lock" : "fa-utensils"} text-xl"></i>
      </div>
      <h1 class="text-lg font-bold text-slate-800">${checking ? "Memeriksa akses akun" : premiumRequired ? "Paket Premium diperlukan" : restricted ? "Fitur ini dibatasi" : denied ? "Akun belum diizinkan" : "Masuk ke MBG System"}</h1>
      <p class="mt-2 text-sm leading-6 text-slate-500">${checking ? "Mohon tunggu sebentar." : premiumRequired ? "Paket Gratis hanya dapat membuka profil. Upgrade paket untuk menggunakan seluruh fitur pengelolaan SPPG." : restricted ? "Halaman ini hanya dapat dibuka oleh Super Admin. Tautan fitur ini disembunyikan dari sidebar untuk role Anda." : denied ? "Minta Super Admin mendaftarkan email Google Anda sebelum login." : "Hanya akun Google yang didaftarkan oleh Super Admin yang dapat menggunakan aplikasi."}</p>
      ${premiumRequired ? `<a href="./landing-page/console.html" class="mt-5 inline-flex items-center justify-center gap-2 rounded-xl bg-sky-600 px-5 py-3 text-sm font-semibold text-white hover:bg-sky-700">Lihat profil &amp; paket</a>` : checking || restricted ? "" : `<button onclick="handleLoginClick()" class="mt-5 inline-flex items-center justify-center gap-2 rounded-xl bg-sky-600 px-5 py-3 text-sm font-semibold text-white hover:bg-sky-700"><i class="fa-brands fa-google"></i> Login dengan Google</button>`}
    </section>`;
}

function hideAccessGate() {
  document.getElementById("accountAccessGate")?.classList.add("hidden");
}

function groupSidebarNavigation(nav) {
  if (!nav) return;
  const entries = [...nav.children].flatMap((child) => {
    if (child.matches("a.nav-item") || child.id === "nav-absensi-group") return [child];
    if (child.classList.contains("nav-section")) {
      return [...child.children].filter((nested) => nested.matches("a.nav-item") || nested.id === "nav-absensi-group");
    }
    return [];
  });
  if (!entries.length) return;
  const itemInfo = (item) => {
    if (item.id === "nav-absensi-group") return { key: "absensi", section: "Program & Distribusi", order: 2 };
    const link = item.matches("a") ? item : item.querySelector("a[href]");
    const target = link ? new URL(link.href, location.href) : null;
    const page = target?.pathname.split("/").pop() || "";
    const operational = page === "barang.html" && target.searchParams.get("jenis") === "operasional";
    const infoById = {
      "nav-dashboard": ["dashboard", "Ringkasan", 0],
      "nav-applications": ["applications", "Ringkasan", 1],
      "nav-barang": ["barang", "Kelola Barang", 0],
      "nav-operasional": ["operasional", "Operasional", 0],
      "nav-master-barang": ["master", "Kelola Barang", 2],
      "nav-supplier": ["supplier", "Kelola Barang", 3],
      "nav-menu": ["menu", "Operasional", 1],
      "nav-referensi-menu": ["referensi", "Operasional", 2],
      "nav-limbah": ["limbah", "Operasional", 3],
      "nav-pm": ["pm", "Program & Distribusi", 0],
      "nav-distribusi": ["distribusi", "Program & Distribusi", 1],
      "nav-dokumen": ["dokumen", "Dokumen", 0],
      "nav-surat": ["surat", "Dokumen", 1],
      "nav-users": ["users", "Administrasi", 0],
      "nav-setting": ["setting", "Administrasi", 1],
      "nav-tentang": ["tentang", "Administrasi", 2],
    }[item.id];
    if (infoById) return { key: infoById[0], section: infoById[1], order: infoById[2], link, page, target };
    const infoByPage = {
      "index.html": [target?.searchParams.get("view") === "applications" ? "applications" : "dashboard", "Ringkasan", target?.searchParams.get("view") === "applications" ? 1 : 0],
      "barang.html": [operational ? "operasional" : "barang", operational ? "Operasional" : "Kelola Barang", 0],
      "master-barang.html": ["master", "Kelola Barang", 2],
      "supplier.html": ["supplier", "Kelola Barang", 3],
      "stok.html": ["stok", "Operasional", 0],
      "menu.html": ["menu", "Operasional", 1],
      "referensi-menu.html": ["referensi", "Operasional", 2],
      "limbah.html": ["limbah", "Operasional", 3],
      "pm.html": ["pm", "Program & Distribusi", 0],
      "distribusi.html": ["distribusi", "Program & Distribusi", 1],
      "dokumen.html": ["dokumen", "Dokumen", 0],
      "surat.html": ["surat", "Dokumen", 1],
      "user.html": ["users", "Administrasi", 0],
      "setting.html": ["setting", "Administrasi", 1],
      "tentang.html": ["tentang", "Administrasi", 2],
    }[page];
    return infoByPage ? { key: infoByPage[0], section: infoByPage[1], order: infoByPage[2], link, page, target } : null;
  };
  const sectionOrder = ["Ringkasan", "Kelola Barang", "Operasional", "Program & Distribusi", "Dokumen", "Administrasi"];
  const currentPage = location.pathname.split("/").pop() || "index.html";
  const groupedItems = new Map(sectionOrder.map((label) => [label, []]));
  entries.forEach((item) => {
    const info = itemInfo(item);
    if (!info) return;
    if (info.link) {
      const label = ({ dashboard: "Dashboard", applications: "Aplikasi", barang: "Kelola Barang", operasional: "Kelola Operasional", master: "Master Barang", supplier: "Data Supplier", stok: "Stok Barang", menu: "Menu & PO", referensi: "Referensi Menu MBG", limbah: "Limbah", pm: "Penerima Manfaat", distribusi: "Distribusi", dokumen: "Dokumen & LPJ", surat: "Surat Menyurat", users: "Pengguna", setting: "Setting", tentang: "Tentang" })[info.key];
      const text = info.link.querySelector("span");
      if (text && label) text.textContent = label;
      const active = info.key === "applications"
        ? location.pathname.endsWith("index.html") && new URLSearchParams(location.search).get("view") === "applications"
        : info.key === "dashboard"
          ? (location.pathname.endsWith("index.html") || !location.pathname.split("/").pop()) && new URLSearchParams(location.search).get("view") !== "applications"
        : info.key === "barang" ? currentPage === "barang.html" && !isOperationalPage()
        : info.key === "operasional" ? currentPage === "barang.html" && isOperationalPage()
            : info.key === "master" ? isMasterBarangPage()
              : info.page === location.pathname.split("/").pop();
      ["bg-sky-600", "text-white", "shadow-md", "shadow-sky-600/30"].forEach((className) => info.link.classList.toggle(className, active));
      info.link.classList.toggle("hover:bg-slate-800", !active);
      info.link.classList.toggle("hover:text-white", !active);
      if (active) info.link.setAttribute("aria-current", "page");
      else info.link.removeAttribute("aria-current");
    }
    groupedItems.get(info.section)?.push({ item, order: info.order });
  });
  nav.replaceChildren();
  sectionOrder.forEach((label, index) => {
    const sectionItems = (groupedItems.get(label) || []).sort((a, b) => a.order - b.order).map(({ item }) => item);
    if (!sectionItems.length) return;
    const wrapper = document.createElement("div");
    wrapper.className = "nav-section space-y-1";
    const heading = document.createElement("p");
    heading.className = `px-4 pb-1 ${index ? "pt-4" : "pt-1"} text-[9px] font-bold uppercase tracking-[.16em] text-slate-500`;
    heading.textContent = label;
    wrapper.append(heading, ...sectionItems);
    wrapper.classList.toggle("hidden", sectionItems.every((item) => item.classList.contains("hidden")));
    nav.appendChild(wrapper);
  });
}

function updateRoleNavigation() {
  const role = window.appState.access?.role;
  const allowedPages = getRoleAllowedPages(role);
  const superAdmin = isSuperAdmin();
  const currentPage = location.pathname.split("/").pop() || "index.html";
  if (role && !canUseCurrentPage(role)) {
    location.replace("./index.html");
    return;
  }
  const nav = document.querySelector("#sidebar nav");
  if (nav && !nav.querySelector("#nav-applications")) {
    const link = document.createElement("a");
    const active = currentPage === "index.html" && new URLSearchParams(location.search).get("view") === "applications";
    link.id = "nav-applications";
    link.href = "./index.html?view=applications";
    link.className = `nav-item flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-200 ${active ? "bg-sky-600 text-white shadow-md shadow-sky-600/30" : "hover:bg-slate-800 hover:text-white"}`;
    link.innerHTML = '<i class="fa-solid fa-layer-group w-5 text-center"></i><span>Aplikasi</span>';
    const dashboardLink = nav.querySelector("#nav-dashboard, a[href='./index.html']");
    if (dashboardLink?.parentElement === nav) dashboardLink.after(link);
    else nav.prepend(link);
  }
  if (nav && !nav.querySelector("#nav-limbah")) {
    const link = document.createElement("a");
    const active =
      (location.pathname.split("/").pop() || "index.html") === "limbah.html";
    link.id = "nav-limbah";
    link.href = "./limbah.html";
    link.className = `nav-item flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-200 ${active ? "bg-sky-600 text-white shadow-md shadow-sky-600/30" : "hover:bg-slate-800 hover:text-white"}`;
    link.innerHTML =
      '<i class="fa-solid fa-recycle w-5 text-center"></i><span>Limbah</span>';
    const after = nav.querySelector('#nav-menu, a[href="./menu.html"]');
    const anchor =
      after?.parentElement === nav
        ? after
        : nav.querySelector('#nav-barang, a[href="./barang.html"]');
    if (anchor?.parentElement === nav) anchor.after(link);
    else nav.appendChild(link);
  }
  if (nav && !nav.querySelector("#nav-operasional")) {
    const link = document.createElement("a");
    link.id = "nav-operasional";
    link.href = "./barang.html?jenis=operasional";
    link.className =
      "nav-item flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-200";
    link.innerHTML =
      '<i class="fa-solid fa-toolbox w-5 text-center"></i><span>Kelola Operasional</span>';
    const barangLink = nav.querySelector(
      '#nav-barang, a[href="./barang.html"]',
    );
    if (barangLink?.parentElement === nav) barangLink.after(link);
    else nav.appendChild(link);
  }
  if (nav && !nav.querySelector("#nav-master-barang")) {
    const link = document.createElement("a");
    link.id = "nav-master-barang";
    link.href = "./master-barang.html";
    link.className =
      "nav-item flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-200";
    link.innerHTML =
      '<i class="fa-solid fa-list-check w-5 text-center"></i><span>Master Barang</span>';
    const after = nav.querySelector("#nav-operasional");
    if (after?.parentElement === nav) after.after(link);
    else nav.appendChild(link);
  }
  if (nav && !nav.querySelector("#nav-absensi-group")) {
    const group = document.createElement("div");
    group.id = "nav-absensi-group";
    group.className = "space-y-1";
    const expanded = currentPage === "absensi.html";
    group.innerHTML = `<button id="nav-absensi-toggle" type="button" aria-expanded="${expanded}" onclick="toggleAbsensiNavigation()" class="nav-item flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left transition-all duration-200 hover:bg-slate-800 hover:text-white ${expanded ? "bg-sky-600 text-white shadow-md shadow-sky-600/30" : ""}"><i class="fa-solid fa-clipboard-user w-5 text-center"></i><span class="flex-1">Absensi</span><i class="fa-solid fa-chevron-down text-[10px] transition-transform ${expanded ? "rotate-180" : ""}"></i></button><div id="nav-absensi-submenu" class="${expanded ? "" : "hidden"} ml-5 space-y-1 border-l border-slate-700 pl-3">${[["relawan", "Relawan", "fa-users"], ["divisi", "Divisi & Jam Kerja", "fa-layer-group"], ["riwayat", "Riwayat", "fa-clock-rotate-left"]].map(([tab, label, icon]) => `<a href="./absensi.html?tab=${tab}" data-absensi-tab="${tab}" class="nav-item flex items-center gap-2 rounded-lg px-3 py-2 text-xs transition hover:bg-slate-800 hover:text-white"><i class="fa-solid ${icon} w-4 text-center text-[10px]"></i><span>${label}</span></a>`).join("")}</div>`;
    const after = nav.querySelector('#nav-pm, a[href="./pm.html"]');
    if (after?.parentElement === nav) after.after(group);
    else nav.appendChild(group);
  }
  if (nav && !nav.querySelector("#nav-distribusi")) {
    const link = document.createElement("a");
    link.id = "nav-distribusi";
    link.href = "./distribusi.html";
    link.className = "nav-item flex items-center gap-3 rounded-xl px-4 py-3 transition-all duration-200 hover:bg-slate-800 hover:text-white";
    link.innerHTML = '<i class="fa-solid fa-truck-fast w-5 text-center"></i><span>Distribusi</span>';
    const anchor = nav.querySelector("#nav-pm");
    if (anchor?.parentElement === nav) anchor.after(link);
    else nav.appendChild(link);
  }
  const distributionLink = nav?.querySelector("#nav-distribusi");
  const distributionActive = currentPage === "distribusi.html";
  distributionLink?.classList.toggle("bg-sky-600", distributionActive);
  distributionLink?.classList.toggle("text-white", distributionActive);
  distributionLink?.classList.toggle("shadow-md", distributionActive);
  distributionLink?.classList.toggle("shadow-sky-600/30", distributionActive);
  distributionLink?.classList.toggle("hover:bg-slate-800", !distributionActive);
  distributionLink?.classList.toggle("hover:text-white", !distributionActive);
  const pmLink = nav?.querySelector("#nav-pm");
  if (pmLink && distributionActive) {
    pmLink.classList.remove("bg-sky-600", "text-white", "shadow-md", "shadow-sky-600/30");
    pmLink.classList.add("hover:bg-slate-800", "hover:text-white");
  }
  const activeAbsensiTab = new URLSearchParams(location.search).get("tab") || "relawan";
  nav?.querySelectorAll("[data-absensi-tab]").forEach((link) => {
    const active = currentPage === "absensi.html" && link.dataset.absensiTab === activeAbsensiTab;
    link.classList.toggle("bg-sky-600", active);
    link.classList.toggle("text-white", active);
    link.classList.toggle("font-semibold", active);
  });
  const barangLink = nav?.querySelector('#nav-barang, a[href="./barang.html"]');
  const operationalLink = nav?.querySelector("#nav-operasional");
  const masterBarangLink = nav?.querySelector("#nav-master-barang");
  [
    [barangLink, currentPage === "barang.html" && !isOperationalPage()],
    [operationalLink, isOperationalPage()],
    [masterBarangLink, isMasterBarangPage()],
  ].forEach(([link, active]) => {
    if (!link) return;
    link.classList.toggle("bg-sky-600", active);
    link.classList.toggle("text-white", active);
    link.classList.toggle("shadow-md", active);
    link.classList.toggle("shadow-sky-600/30", active);
    link.classList.toggle("hover:bg-slate-800", !active);
    link.classList.toggle("hover:text-white", !active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  if (nav && !nav.querySelector("#nav-surat")) {
    const link = document.createElement("a");
    const active =
      (location.pathname.split("/").pop() || "index.html") === "surat.html";
    link.id = "nav-surat";
    link.href = "./surat.html";
    link.className = `nav-item flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-200 ${active ? "bg-sky-600 text-white shadow-md shadow-sky-600/30" : "hover:bg-slate-800 hover:text-white"}`;
    link.innerHTML =
      '<i class="fa-solid fa-envelope-open-text w-5 text-center"></i><span>Surat Menyurat</span>';
    const after = nav.querySelector('#nav-dokumen, a[href="./dokumen.html"]');
    if (after?.parentElement === nav) after.after(link);
    else nav.appendChild(link);
  }
  if (nav && !nav.querySelector("#nav-referensi-menu")) {
    const active = currentPage === "referensi-menu.html";
    const link = document.createElement("a");
    link.id = "nav-referensi-menu";
    link.href = "./referensi-menu.html";
    link.className = `nav-item flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-200 ${active ? "bg-sky-600 text-white shadow-md shadow-sky-600/30" : "hover:bg-slate-800 hover:text-white"}`;
    link.innerHTML =
      '<i class="fa-solid fa-book-open w-5 text-center"></i><span>Referensi Menu MBG</span>';
    const after = nav.querySelector('#nav-menu, a[href="./menu.html"]');
    if (after?.parentElement === nav) after.after(link);
    else nav.appendChild(link);
  }
  nav?.querySelectorAll("a.nav-item").forEach((link) => {
    const target = new URL(link.href, location.href);
    const page = target.pathname.split("/").pop() || "index.html";
    const menuRoleAllowed =
      page === "menu.html" &&
      [USER_ROLES.SUPER_ADMIN, USER_ROLES.ASLAP].includes(role);
    const allowedPage = menuRoleAllowed || (page === "barang.html" && target.searchParams.get("jenis") === "operasional" ? role === USER_ROLES.ACCOUNTANT || isAdminRole(role) : allowedPages.includes("*") || allowedPages.includes(page));
    const isAdminUsers = page === "user.html";
    link.classList.toggle("hidden", isAdminUsers ? !superAdmin : !allowedPage);
  });
  const attendanceGroup = document.getElementById("nav-absensi-group");
  if (attendanceGroup) {
    const availableLinks = [...attendanceGroup.querySelectorAll("a.nav-item")].filter((link) => !link.classList.contains("hidden"));
    attendanceGroup.classList.toggle("hidden", availableLinks.length === 0);
  }
  groupSidebarNavigation(nav);
  renderApprovedStockModeSetting();
  const readOnly = role === USER_ROLES.NUTRITIONIST;
  if (role) {
    document.querySelectorAll('button[onclick="openModalPM()"]')
      .forEach((button) => button.classList.toggle("hidden", !isAdminRole(role)));
    document.querySelectorAll('button[onclick="saveDailyPMSnapshot()"]')
      .forEach((button) => button.classList.toggle("hidden", !isAdminRole(role)));
  }
  if (role === USER_ROLES.ACCOUNTANT && currentPage === "menu.html") {
    const addMenu = document.querySelector('button[onclick="openPurchaseOrderModal()"]');
    addMenu?.classList.toggle("hidden", role === USER_ROLES.ACCOUNTANT);
    document.querySelectorAll('#menuTableBody button[onclick]').forEach((button) => button.classList.toggle("hidden", role === USER_ROLES.ACCOUNTANT));
  }
  if (readOnly && currentPage === "index.html") {
    document.querySelectorAll('#view-pm .pm-card-actions, #view-pm button[onclick="openModalPM()"], #view-pm button[onclick="saveDailyPMSnapshot()"]')
      .forEach((element) => element.classList.add("hidden"));
  }
  if (readOnly && currentPage === "limbah.html") {
    document.querySelector('button[onclick="openLimbahModal()"]')?.classList.add("hidden");
  }
  if (readOnly && currentPage === "pm.html") {
    document.querySelector('button[onclick="openModalPM()"]')?.classList.add("hidden");
    document.querySelector('button[onclick="saveDailyPMSnapshot()"]')?.classList.add("hidden");
  }
  if (readOnly && currentPage === "master-barang.html") {
    document.querySelector('button[onclick="openMasterBarangModal()"]')?.classList.add("hidden");
  }
  if (role === USER_ROLES.NUTRITIONIST && currentPage === "barang.html") {
    document.querySelector('button[onclick="openModalBarang()"]')?.classList.add("hidden");
  }
  if (role === USER_ROLES.NUTRITIONIST && currentPage === "barang.html" && !isOperationalPage()) {
    document.querySelectorAll('#barangTableBody button[onclick]').forEach((button) => {
      if (/editBarang|promptDelete/.test(button.getAttribute("onclick") || "")) button.classList.add("hidden");
      if (/openDetailBarang/.test(button.getAttribute("onclick") || "")) button.classList.remove("hidden");
    });
  }
  if (role === USER_ROLES.NUTRITIONIST && currentPage === "barang.html" && isOperationalPage()) {
    document.querySelector('button[onclick="openModalBarang()"]')?.classList.add("hidden");
    document.querySelectorAll('#barangTableBody button[onclick]').forEach((button) => {
      if (/editBarang|promptDelete/.test(button.getAttribute("onclick") || "")) button.classList.add("hidden");
    });
  }
  if (readOnly && currentPage === "limbah.html") {
    document.querySelectorAll('#limbahTableBody button[onclick]').forEach((button) => {
      if (/editLimbah|deleteLimbah/.test(button.getAttribute("onclick") || "")) button.classList.add("hidden");
    });
  }
  if (readOnly && currentPage === "stok.html") {
    document.querySelector('button[onclick="openStockItemModal()"]')?.classList.add("hidden");
    document.querySelectorAll('#stockTableBody button[onclick], #adminPwaStockList button[onclick]').forEach((button) => {
      if (/openStockUpdate|openStockMinimum|openStocktake|promptStockDelete/.test(button.getAttribute("onclick") || "")) button.classList.add("hidden");
    });
  }
}

function setupInstallPrompt() {
  const installButton = document.getElementById("installAppBtn");
  if (!installButton) return;

  const installStorageKey = () => "mbgPwaInstalled";

  const showInstallButton = () => {
    installButton.classList.remove("hidden");
    installButton.classList.add("inline-flex");
  };
  const markInstalled = () => {
    try {
      localStorage.setItem(installStorageKey(), "true");
    } catch {}
    showInstallButton();
    installButton.disabled = true;
    installButton.classList.remove(
      "hover:bg-emerald-500/20",
      "text-emerald-300",
    );
    installButton.classList.add("cursor-default", "text-emerald-200");
    installButton.innerHTML =
      '<i class="fa-solid fa-circle-check"></i><span>Terinstal</span>';
  };
  const installedPreviously =
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true ||
    localStorage.getItem(installStorageKey()) === "true";
  if (installedPreviously) {
    markInstalled();
    return;
  }

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPrompt = event;
    showInstallButton();
  });

  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    markInstalled();
    showToast("MBG berhasil dipasang sebagai aplikasi", "success");
  });

  installButton.addEventListener("click", async () => {
    if (!deferredPrompt) {
      showToast(
        "Browser belum menyediakan proses pemasangan aplikasi.",
        "info",
      );
      return;
    }

    deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice.outcome === "accepted") {
      markInstalled();
      showToast("Proses pemasangan dimulai", "success");
    } else {
      showToast("Pemasangan dibatalkan", "info");
    }
    deferredPrompt = null;
  });
}

window.showToast = function (msg, type = "info") {
  const container = document.getElementById("toastContainer");
  if (!container) return;
  if (type === "error") {
    const existingError = [...container.children].find((item) => item.dataset.toastType === "error" && item.textContent.trim() === String(msg));
    if (existingError) return;
  }
  container.style.zIndex = "120";

  const toast = document.createElement("div");
  const bg =
    type === "success"
      ? "bg-emerald-600"
      : type === "error"
        ? "bg-red-600"
        : "bg-slate-800";
  toast.className = `${bg} text-white text-xs px-4 py-3 rounded-xl shadow-xl flex items-center gap-2 transition-all duration-300 pointer-events-auto transform translate-y-2 opacity-0`;
  toast.dataset.toastType = type;
  toast.innerHTML = `<i class="fa-solid ${type === "success" ? "fa-circle-check" : "fa-circle-info"}"></i> <span>${msg}</span>`;

  container.appendChild(toast);
  setTimeout(() => {
    toast.classList.remove("translate-y-2", "opacity-0");
  }, 10);
  setTimeout(() => {
    toast.classList.add("opacity-0");
    setTimeout(() => toast.remove(), 300);
  }, 3500);
};

function openActionModal({ title, message, confirmLabel = "Lanjutkan", kind = "confirm", prompt = false, required = false }) {
  return new Promise((resolve) => {
    let overlay = document.getElementById("appActionModal");
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "appActionModal";
      overlay.className = "fixed inset-0 z-[130] hidden items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm";
      overlay.innerHTML = '<div class="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="appActionModalTitle" aria-describedby="appActionModalMessage"><div id="appActionModalIcon" class="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl"></div><h2 id="appActionModalTitle" class="text-lg font-bold text-slate-900"></h2><p id="appActionModalMessage" class="mt-2 text-sm leading-6 text-slate-600"></p><textarea id="appActionModalInput" class="mt-4 hidden w-full rounded-xl border border-slate-200 p-3 text-left text-sm outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100" rows="3" maxlength="300"></textarea><div id="appActionModalActions" class="mt-6 flex justify-center gap-3"></div></div>';
      document.body.appendChild(overlay);
    }
    const success = kind === "success";
    const titleNode = overlay.querySelector("#appActionModalTitle");
    const messageNode = overlay.querySelector("#appActionModalMessage");
    const icon = overlay.querySelector("#appActionModalIcon");
    const input = overlay.querySelector("#appActionModalInput");
    const actions = overlay.querySelector("#appActionModalActions");
    titleNode.textContent = title;
    messageNode.textContent = message;
    input.classList.toggle("hidden", !prompt);
    input.value = "";
    input.classList.remove("border-rose-500", "ring-2", "ring-rose-100");
    input.placeholder = prompt ? "Tuliskan catatan" : "";
    icon.className = `mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl ${success ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700"}`;
    icon.innerHTML = `<i class="fa-solid ${success ? "fa-circle-check" : "fa-triangle-exclamation"} text-2xl"></i>`;
    actions.replaceChildren();
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "rounded-xl bg-slate-100 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-200";
    cancel.textContent = success ? "Tutup" : "Batal";
    const finish = (value) => {
      overlay.classList.add("hidden");
      overlay.classList.remove("flex");
      document.removeEventListener("keydown", handleEscape);
      resolve(value);
    };
    const handleEscape = (event) => {
      if (event.key === "Escape") finish(prompt ? null : false);
    };
    document.addEventListener("keydown", handleEscape);
    overlay.onclick = (event) => {
      if (event.target === overlay) finish(prompt ? null : false);
    };
    cancel.addEventListener("click", () => finish(prompt ? null : false), { once: true });
    actions.appendChild(cancel);
    if (!success) {
      const confirmButton = document.createElement("button");
      confirmButton.type = "button";
      confirmButton.className = "rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-rose-700 focus:outline-none focus:ring-4 focus:ring-rose-200";
      confirmButton.textContent = confirmLabel;
      confirmButton.addEventListener("click", () => {
        if (prompt && required && !input.value.trim()) {
          input.classList.add("border-rose-500", "ring-2", "ring-rose-100");
          input.focus();
          return;
        }
        finish(prompt ? input.value.trim() : true);
      });
      actions.appendChild(confirmButton);
      requestAnimationFrame(() => (prompt ? input : confirmButton).focus());
    } else {
      requestAnimationFrame(() => cancel.focus());
    }
    overlay.classList.remove("hidden");
    overlay.classList.add("flex");
  });
}

window.showConfirmModal = (message, confirmLabel = "Ya, lanjutkan") =>
  openActionModal({ title: "Konfirmasi tindakan", message, confirmLabel });
window.showPromptModal = (message, title = "Tambahkan catatan", required = false) =>
  openActionModal({ title, message, confirmLabel: "Simpan catatan", prompt: true, required });
window.showSuccessModal = (message, title = "Berhasil") =>
  openActionModal({ title, message, kind: "success" });

function setButtonLoading(button, loading, loadingText) {
  if (!button) return;
  if (loading) {
    button.dataset.originalContent = button.innerHTML;
    button.disabled = true;
    button.classList.add("opacity-70", "cursor-wait");
    button.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i><span>${loadingText}</span>`;
  } else {
    button.disabled = false;
    button.classList.remove("opacity-70", "cursor-wait");
    button.innerHTML = button.dataset.originalContent || button.innerHTML;
  }
}

function formatFileSize(bytes) {
  const size = Number(bytes);
  if (!Number.isFinite(size) || size < 0) return "-";
  if (size < 1024) return `${size} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = size / 1024;
  let unit = units[0];
  for (let index = 1; value >= 1024 && index < units.length - 1; index += 1) {
    value /= 1024;
    unit = units[index];
  }
  return `${value.toLocaleString("id-ID", { maximumFractionDigits: 2 })} ${unit}`;
}

function getDocumentSizeBytes(value) {
  if (Number.isFinite(Number(value))) return Number(value);
  const match = String(value || "")
    .trim()
    .match(/^([\d.,]+)\s*(B|KB|MB|GB|TB)$/i);
  if (!match) return 0;
  const amount = Number(match[1].replace(",", "."));
  const unitIndex = ["B", "KB", "MB", "GB", "TB"].indexOf(
    match[2].toUpperCase(),
  );
  return amount * 1024 ** Math.max(unitIndex, 0);
}

function formatDocumentSize(value) {
  if (value === null || value === undefined || value === "") return "-";
  if (!Number.isFinite(Number(value))) return escapeHtml(value);
  return formatFileSize(Number(value));
}

function showDriveApiError(error) {
  const message = String(error?.message || "");
  const errorCode = String(error?.code || "");
  if (errorCode === "auth/unauthorized-domain") {
    showToast(
      `Domain ${location.hostname} belum diizinkan di Firebase Authentication. Tambahkan domain ini pada Authorized domains.`,
      "error",
    );
    return;
  }
  if (errorCode === "auth/popup-blocked") {
    showToast(
      "Popup login diblokir browser. Izinkan pop-up untuk situs ini lalu coba login lagi.",
      "error",
    );
    return;
  }
  const setupNotice = document.getElementById("driveApiSetupNotice");
  const isApiDisabled =
    /has not been used|is disabled|SERVICE_DISABLED|accessNotConfigured/i.test(
      message,
    );
  if (setupNotice) setupNotice.classList.toggle("hidden", !isApiDisabled);
  if (isApiDisabled) {
    showDriveReconnectButton(false);
    const storageStatus = document.getElementById("driveStorageStatus");
    const storageUsed = document.getElementById("driveStorageUsed");
    const storageTotal = document.getElementById("driveStorageTotal");
    if (storageStatus) storageStatus.textContent = "Drive API belum aktif";
    if (storageUsed) storageUsed.textContent = "Tidak tersedia";
    if (storageTotal)
      storageTotal.textContent = "Aktifkan Drive API lalu muat ulang halaman";
    showToast(
      "Google Drive API belum aktif. Aktifkan melalui petunjuk di panel storage.",
      "error",
    );
    return;
  }
  if (/popup-closed-by-user|cancelled-popup-request/i.test(message)) return;
  if (/auth\/popup-blocked|popup-blocked/i.test(message)) {
    window.appState.driveLoaded = false;
    showDriveReconnectButton(true);
    renderDokumenTable();
  }
  showToast(message || "Koneksi Google Drive gagal", "error");
  window.appState.driveLoaded = false;
  renderDokumenTable();
}

function renderDriveQuota() {
  const usedElement = document.getElementById("driveStorageUsed");
  const totalElement = document.getElementById("driveStorageTotal");
  const bar = document.getElementById("driveStorageBar");
  const status = document.getElementById("driveStorageStatus");
  const reconnectButton = document.getElementById("driveReconnectButton");
  const documentsTotal = document.getElementById("driveDocumentsTotal");
  const documentBytes = window.appState.dokumen.reduce(
    (total, item) => total + getDocumentSizeBytes(item.size),
    0,
  );
  if (documentsTotal)
    documentsTotal.textContent = formatFileSize(documentBytes);
  if (!usedElement || !totalElement || !bar || !status) return;

  const quota = window.appState.driveQuota;
  if (!quota) {
    const hasWebLogin = Boolean(window.appState.user);
    const needsLoginRefresh = Boolean(
      hasWebLogin &&
      !window.appState.driveAccessToken &&
      !readDrivePermission(window.appState.user.uid),
    );
    const needsDriveReconnect = Boolean(
      hasWebLogin &&
      !window.appState.driveAccessToken &&
      readDrivePermission(window.appState.user.uid),
    );
    const isConnecting = Boolean(
      window.appState.user && window.appState.driveAccessToken,
    );
    usedElement.textContent = needsLoginRefresh
      ? "Izin Drive belum diberikan"
      : needsDriveReconnect
        ? "Web login aktif  -  sesi Drive berakhir"
        : isConnecting
          ? "Sedang memuat..."
          : "Belum login";
    totalElement.textContent = needsLoginRefresh
      ? "Sambungkan Google Drive untuk mengizinkan akses"
      : needsDriveReconnect
        ? "Sambungkan Drive lagi tanpa keluar dari akun web"
        : isConnecting
          ? "Mengambil kapasitas Google Drive..."
          : "Login Google untuk melihat storage";
    status.textContent = needsLoginRefresh
      ? "Izin Drive diperlukan"
      : needsDriveReconnect
        ? "Perlu sambungkan Drive"
        : isConnecting
          ? "Menghubungkan otomatis..."
          : "Belum login";
    reconnectButton?.classList.toggle(
      "hidden",
      !(window.appState.user && !window.appState.driveAccessToken),
    );
    if (reconnectButton && hasWebLogin)
      reconnectButton.innerHTML =
        '<i class="fa-brands fa-google mr-1"></i>Sambungkan Drive';
    bar.style.width = "0%";
    return;
  }

  const used = Number(quota.usage || 0);
  const limit = Number(quota.limit || 0);
  const percent = limit > 0 ? Math.min((used / limit) * 100, 100) : 0;
  usedElement.textContent = formatFileSize(used);
  totalElement.textContent =
    limit > 0
      ? `dari ${formatFileSize(limit)}`
      : "Kuota total tidak dilaporkan Google";
  status.textContent =
    limit > 0
      ? `${percent.toLocaleString("id-ID", { maximumFractionDigits: 1 })}% terpakai`
      : "Pemakaian Drive";
  reconnectButton?.classList.add("hidden");
  bar.style.width = `${percent}%`;
}

async function authorizeGoogleDrive() {
  if (!window.appState.user)
    throw new Error("Silakan login Google terlebih dahulu.");
  const cachedToken = readDriveToken(window.appState.user.uid);
  if (cachedToken) {
    window.appState.driveAccessToken = cachedToken;
    return cachedToken;
  }
  try {
    let tokenResponse;
    try {
      tokenResponse = await requestGoogleDriveAccessToken(window.appState.user);
    } catch (error) {
      if (!/interaction_required|login_required|consent_required/i.test(error.message))
        throw error;
      const result = await reauthenticateWithPopup(
        window.appState.user,
        googleProvider,
      );
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (!credential?.accessToken)
        throw new Error("Google belum memberikan akses Drive.");
      tokenResponse = { access_token: credential.accessToken };
    }
    saveDriveToken(
      tokenResponse.access_token,
      window.appState.user.uid,
      tokenResponse.expires_in,
    );
    saveDrivePermission(window.appState.user.uid);
    setDriveLoadingState(true, "Menyambungkan kembali ke Google Drive...");
    return tokenResponse.access_token;
  } catch (error) {
    throw new Error(error?.message || "Penyegaran akses Google Drive gagal.");
  }
}

let googleIdentityServicesPromise = null;

function loadGoogleIdentityServices() {
  if (window.google?.accounts?.oauth2)
    return Promise.resolve(window.google.accounts.oauth2);
  if (googleIdentityServicesPromise) return googleIdentityServicesPromise;

  googleIdentityServicesPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => {
      const oauth = window.google?.accounts?.oauth2;
      if (oauth) resolve(oauth);
      else {
        googleIdentityServicesPromise = null;
        reject(new Error("Google Identity Services tidak tersedia."));
      }
    };
    script.onerror = () => {
      googleIdentityServicesPromise = null;
      reject(new Error("Google Identity Services gagal dimuat."));
    };
    document.head.appendChild(script);
  });
  return googleIdentityServicesPromise;
}

async function requestGoogleDriveAccessToken(user) {
  const oauth = await loadGoogleIdentityServices();
  return new Promise((resolve, reject) => {
    const tokenClient = oauth.initTokenClient({
      client_id: GOOGLE_DRIVE_OAUTH_CLIENT_ID,
      scope: "https://www.googleapis.com/auth/drive",
      login_hint: user?.email || "",
      callback: (response) => {
        if (response.error) {
          if (/origin_mismatch|origin_not_allowed|invalid_client/i.test(response.error)) {
            reject(
              new Error(
                `Alamat aplikasi ${window.location.origin} belum diizinkan pada OAuth Google. Tambahkan alamat ini ke Authorized JavaScript origins di Google Cloud Console.`,
              ),
            );
            return;
          }
          reject(
            new Error(
              response.error_description ||
                `Google Drive meminta interaksi tambahan (${response.error}).`,
            ),
          );
          return;
        }
        if (!response.access_token) {
          reject(new Error("Google tidak mengembalikan token akses Drive."));
          return;
        }
        resolve(response);
      },
      error_callback: (error) => {
        reject(
          new Error(
            error?.type === "popup_failed_to_open"
              ? "Popup Google terhalang. Izinkan popup untuk situs ini lalu coba lagi."
              : error?.message ||
                `Jendela token Google gagal dibuka (${error?.type || "unknown"}).`,
          ),
        );
      },
    });
    try {
      tokenClient.requestAccessToken({ prompt: "" });
    } catch (error) {
      reject(error);
    }
  });
}

if (
  document.getElementById("sppSupplierRows") ||
  document.getElementById("driveStorageStatus")
) {
  loadGoogleIdentityServices().catch((error) =>
    console.warn("Google Identity Services belum siap:", error),
  );
}

function setDriveLoadingState(
  isLoading,
  message = "Menghubungkan ke Google Drive...",
) {
  const tbody = document.getElementById("dokumenTableBody");
  const count = document.getElementById("driveFilesCount");
  const status = document.getElementById("driveStorageStatus");
  const reconnectButton = document.getElementById("driveReconnectButton");
  if (isLoading) {
    reconnectButton?.classList.add("hidden");
    if (count)
      count.innerHTML =
        '<i class="fa-solid fa-spinner fa-spin mr-1"></i>Memuat file...';
    if (status)
      status.innerHTML =
        '<i class="fa-solid fa-spinner fa-spin mr-1"></i>Menghubungkan...';
    if (tbody)
      tbody.innerHTML = `<tr><td colspan="7" class="py-10 text-center text-sm font-medium text-sky-700"><i class="fa-solid fa-spinner fa-spin mr-2"></i>${escapeHtml(message)}</td></tr>`;
  }
}

function showDriveReconnectButton(visible) {
  const button = document.getElementById("driveReconnectButton");
  button?.classList.toggle("hidden", !visible);
}

function readDrivePermission(userId) {
  try {
    const saved = JSON.parse(
      localStorage.getItem("mbgDrivePermission") || "null",
    );
    return saved?.userId === userId && saved.scopeVersion === 4;
  } catch {
    return false;
  }
}

function saveDrivePermission(userId) {
  try {
    localStorage.setItem(
      "mbgDrivePermission",
      JSON.stringify({ userId, scopeVersion: 4 }),
    );
  } catch {}
}

function saveDrivePermissionFromUser(user) {
  if (!user) return;
  const provider = user.providerData?.find(
    (entry) => entry.providerId === "google.com",
  );
  if (provider) saveDrivePermission(user.uid);
}

function readDriveToken(userId) {
  try {
    const saved = JSON.parse(
      localStorage.getItem("mbgDriveSession") ||
        sessionStorage.getItem("mbgDriveSession") ||
        "null",
    );
    if (
      !saved ||
      saved.userId !== userId ||
      saved.scopeVersion !== 5 ||
      saved.expiresAt <= Date.now()
    ) {
      if (saved?.expiresAt <= Date.now()) {
        sessionStorage.removeItem("mbgDriveSession");
        localStorage.removeItem("mbgDriveSession");
      }
      return null;
    }
    return saved.accessToken;
  } catch {
    return null;
  }
}

function saveDriveToken(accessToken, userId, expiresInSeconds) {
  window.appState.driveAccessToken = accessToken;
  const reportedExpiry = Number(expiresInSeconds);
  const cacheExpirySeconds = Number.isFinite(reportedExpiry)
    ? Math.max(60, Math.min(reportedExpiry, 50 * 60))
    : 50 * 60;
  const expiresAt = Date.now() + cacheExpirySeconds * 1000;
  try {
    sessionStorage.setItem(
      "mbgDriveSession",
      JSON.stringify({
        accessToken,
        userId,
        scopeVersion: 5,
        expiresAt,
      }),
    );
    localStorage.setItem(
      "mbgDriveSession",
      JSON.stringify({
        accessToken,
        userId,
        scopeVersion: 5,
        expiresAt,
      }),
    );
  } catch {}
}

function clearDriveToken() {
  window.appState.driveAccessToken = null;
  window.appState.driveQuota = null;
  window.appState.dokumen = [];
  window.appState.driveLoaded = false;
  try {
    sessionStorage.removeItem("mbgDriveSession");
    localStorage.removeItem("mbgDriveSession");
  } catch {}
  renderDriveQuota();
  renderDokumenTable();
  renderGoogleDriveInfo();
}

async function loadDriveQuota(accessToken) {
  accessToken = await authorizeGoogleDrive();
  const response = await fetch(
    "https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress),storageQuota",
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  const result = await response.json();
  if (response.status === 401) {
    clearDriveToken();
    window.appState.driveLoaded = false;
    showDriveReconnectButton(true);
  }
  if (!response.ok)
    throw new Error(
      result.error?.message || "Tidak dapat membaca kapasitas Google Drive.",
    );
  window.appState.driveQuota = result.storageQuota || {};
  showDriveReconnectButton(false);
  renderDriveQuota();
  renderGoogleDriveInfo();
  return result;
}

async function refreshDriveConnection(accessToken) {
  window.appState.driveLoaded = false;
  setDriveLoadingState(
    true,
    "Memuat penyimpanan dan daftar file Google Drive...",
  );
  const account = await loadDriveQuota(accessToken);
  const accountLabel = document.getElementById("driveAccountLabel");
  if (accountLabel) {
    accountLabel.textContent =
      account.user?.emailAddress || "Google Drive terhubung";
  }
  await loadDriveFiles(accessToken);
}

function getDriveCategory(file) {
  return (
    file.description?.match(/Dokumen MBG\s*[-:]\s*(.+)/i)?.[1]?.trim() ||
    "Google Drive"
  );
}

async function loadDriveFolderDetails(accessToken) {
  const response = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(DOCUMENTS_DRIVE_FOLDER_ID)}?supportsAllDrives=true&fields=id,name,mimeType,webViewLink,capabilities(canAddChildren)`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  const result = await response.json().catch(() => ({}));
  if (response.status === 401) clearDriveToken();
  if (!response.ok) {
    const reason = result.error?.errors?.[0]?.reason || result.error?.status || "";
    throw new Error(
      [403, 404].includes(response.status)
        ? `Folder Dokumen tidak dapat dibuka oleh akun ${window.appState.user?.email || "Google yang tersambung"} (HTTP ${response.status}). Bagikan folder ini ke akun tersebut sebagai Editor.`
        : result.error?.message || `Gagal membaca folder Dokumen (${reason || response.status}).`,
    );
  }
  if (result.mimeType !== "application/vnd.google-apps.folder")
    throw new Error("ID tujuan Dokumen tidak mengarah ke folder Google Drive.");
  return result;
}

async function loadDriveFiles(accessToken = window.appState.driveAccessToken) {
  if (!window.appState.user) return;
  accessToken = await authorizeGoogleDrive();
  window.appState.driveLoaded = false;
  setDriveLoadingState(true, "Memuat file dari Google Drive...");
  const folderLabel = document.getElementById("driveFolderLabel");
  const folderLink = document.getElementById("driveFolderLink");
  if (folderLabel) folderLabel.textContent = "Memeriksa folder tujuan...";
  const folderId = window.appState.driveCurrentFolderId || DOCUMENTS_DRIVE_FOLDER_ID;
  const folder = folderId === DOCUMENTS_DRIVE_FOLDER_ID
    ? await loadDriveFolderDetails(accessToken)
    : await loadDriveFolderById(accessToken, folderId);
  window.appState.driveCurrentFolderName = folder.name || "Folder Drive";
  if (folderLabel) folderLabel.textContent = folder.name;
  if (folderLink) folderLink.href = folder.webViewLink || `https://drive.google.com/drive/folders/${encodeURIComponent(folderId)}`;
  renderDriveFolderNavigation();
  const files = [];
  let pageToken = "";
  do {
    const params = new URLSearchParams({
      q: `'${folderId}' in parents and trashed = false`,
      pageSize: "100",
      orderBy: "modifiedTime desc",
      fields:
        "nextPageToken,files(id,name,mimeType,size,createdTime,modifiedTime,webViewLink,description,owners(displayName,emailAddress))",
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true",
    });
    if (pageToken) params.set("pageToken", pageToken);
    const response = await fetch(
      `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    const result = await response.json();
    if (response.status === 401) {
      clearDriveToken();
      window.appState.driveLoaded = false;
      showDriveReconnectButton(true);
    }
    if (!response.ok) {
      throw new Error(
        result.error?.message || "Gagal mengambil daftar file Google Drive.",
      );
    }
    files.push(...(result.files || []));
    pageToken = result.nextPageToken || "";
  } while (pageToken);

  window.appState.dokumen = files.map((file) => ({
    ...file,
    category: getDriveCategory(file),
  }));
  window.appState.driveLoaded = true;
  showDriveReconnectButton(false);
  renderDokumenTable();
  renderDashboardOperationsPanels();
  updateDashboardMetrics();
}

async function loadDriveFolderById(accessToken, folderId) {
  const response = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?supportsAllDrives=true&fields=id,name,mimeType,webViewLink,parents,capabilities(canAddChildren)`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error?.message || "Folder tidak dapat dibuka.");
  if (result.mimeType !== "application/vnd.google-apps.folder")
    throw new Error("Item ini bukan folder Google Drive.");
  return result;
}

function renderDriveFolderNavigation() {
  const nav = document.getElementById("driveFolderNavigation");
  if (!nav) return;
  const stack = window.appState.driveFolderStack || [];
  const insideSubfolder = window.appState.driveCurrentFolderId !== DOCUMENTS_DRIVE_FOLDER_ID;
  nav.innerHTML = `<button type="button" onclick="openDriveRootFolder()" class="rounded-lg bg-sky-50 px-2.5 py-1.5 text-[11px] font-bold text-sky-700 hover:bg-sky-100"><i class="fa-solid fa-house mr-1"></i>Folder Dokumen</button>${stack.map((folder, index) => `<span class="text-slate-300">/</span><button type="button" onclick="openDriveFolderAt(${index})" class="max-w-40 truncate rounded-lg px-2 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-100">${escapeHtml(folder.name)}</button>`).join("")}${insideSubfolder ? `<span class="text-slate-300">/</span><span class="max-w-48 truncate rounded-lg bg-slate-100 px-2.5 py-1.5 text-[11px] font-bold text-slate-800">${escapeHtml(window.appState.driveCurrentFolderName || "Folder")}</span>` : ""}`;
  nav.classList.toggle("hidden", !insideSubfolder);
}

window.openDriveRootFolder = async function () {
  window.appState.driveCurrentFolderId = DOCUMENTS_DRIVE_FOLDER_ID;
  window.appState.driveCurrentFolderName = "";
  window.appState.driveFolderStack = [];
  window.appState.drivePage = 1;
  try { await loadDriveFiles(); } catch (error) { showDriveApiError(error); }
};

window.openDriveFolderAt = async function (index) {
  const folder = window.appState.driveFolderStack[index];
  if (!folder) return;
  window.appState.driveCurrentFolderId = folder.id;
  window.appState.driveCurrentFolderName = folder.name;
  window.appState.driveFolderStack = window.appState.driveFolderStack.slice(0, index);
  window.appState.drivePage = 1;
  try { await loadDriveFiles(); } catch (error) { showDriveApiError(error); }
};

window.openDriveFolder = async function (folderId, folderName) {
  const currentId = window.appState.driveCurrentFolderId || DOCUMENTS_DRIVE_FOLDER_ID;
  const currentName = currentId === DOCUMENTS_DRIVE_FOLDER_ID
    ? (document.getElementById("driveFolderLabel")?.textContent || "Folder Dokumen")
    : (window.appState.driveCurrentFolderName || "Folder");
  window.appState.driveFolderStack.push({ id: currentId, name: currentName });
  window.appState.driveCurrentFolderId = folderId;
  window.appState.driveCurrentFolderName = folderName;
  window.appState.drivePage = 1;
  try { await loadDriveFiles(); } catch (error) { showDriveApiError(error); }
};

function formatDriveDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "-"
    : date.toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
}

function getShortFileType(file) {
  const mime = file.mimeType || "";
  const extension = file.name?.match(/\.([^.]+)$/)?.[1];
  const knownTypes = {
    "application/pdf": "PDF",
    "image/jpeg": "JPG",
    "image/png": "PNG",
    "image/gif": "GIF",
    "image/webp": "WEBP",
    "application/vnd.google-apps.document": "DOC",
    "application/vnd.google-apps.spreadsheet": "SHEET",
    "application/vnd.google-apps.presentation": "SLIDE",
  };
  return knownTypes[mime] || extension?.toUpperCase().slice(0, 6) || "FILE";
}

function isDriveImage(file) {
  return (file.mimeType || "").startsWith("image/");
}

window.downloadDriveFile = async function (fileId, button) {
  const file = window.appState.dokumen.find((item) => item.id === fileId);
  if (!file) return;
  if (file.mimeType === "application/vnd.google-apps.folder") {
    showToast("Folder tidak dapat diunduh. Buka folder untuk melihat isinya.", "info");
    return;
  }
  setButtonLoading(button, true, "Mengambil...");
  try {
    const accessToken = await authorizeGoogleDrive();
    const exportOptions = {
      "application/vnd.google-apps.document": {
        mimeType: "application/pdf",
        extension: ".pdf",
      },
      "application/vnd.google-apps.spreadsheet": {
        mimeType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        extension: ".xlsx",
      },
      "application/vnd.google-apps.presentation": {
        mimeType:
          "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        extension: ".pptx",
      },
    };
    const exportOption = exportOptions[file.mimeType];
    const isGoogleDoc = Boolean(exportOption);
    const url = isGoogleDoc
      ? `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/export?mimeType=${encodeURIComponent(exportOption.mimeType)}`
      : `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      if (response.status === 401) clearDriveToken();
      throw new Error(error.error?.message || "Gagal mengunduh file Drive.");
    }
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download =
      isGoogleDoc && !file.name.toLowerCase().endsWith(exportOption.extension)
        ? `${file.name}${exportOption.extension}`
        : file.name;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  } catch (error) {
    showDriveApiError(error);
  } finally {
    setButtonLoading(button, false);
  }
};

window.showDriveFileDetails = async function (fileId) {
  const file = window.appState.dokumen.find((item) => item.id === fileId);
  if (!file) return;
  if (file.mimeType === "application/vnd.google-apps.folder") {
    await window.openDriveFolder(file.id, file.name || "Folder");
    return;
  }
  if (window.appState.drivePreviewUrl) {
    URL.revokeObjectURL(window.appState.drivePreviewUrl);
    window.appState.drivePreviewUrl = null;
  }
  document.getElementById("driveDetailName").textContent = file.name || "-";
  document.getElementById("driveDetailCategory").textContent =
    getDriveCategory(file);
  document.getElementById("driveDetailCreated").textContent = formatDriveDate(
    file.createdTime,
  );
  document.getElementById("driveDetailModified").textContent = formatDriveDate(
    file.modifiedTime,
  );
  document.getElementById("driveDetailSize").textContent = formatFileSize(
    file.size,
  );
  document.getElementById("driveDetailType").textContent = file.mimeType || "-";
  document.getElementById("driveDetailOwner").textContent =
    file.owners?.[0]?.emailAddress || "-";
  const openLink = document.getElementById("driveDetailOpenLink");
  openLink.href =
    file.webViewLink || `https://drive.google.com/file/d/${file.id}/view`;
  document.getElementById("modalDriveDetail").classList.remove("hidden");
  document.getElementById("driveDetailDownload").onclick = (event) =>
    window.downloadDriveFile(file.id, event.currentTarget);
  const previewPanel = document.getElementById("driveImagePreviewPanel");
  const previewImage = document.getElementById("driveImagePreview");
  const previewMessage = document.getElementById("driveImagePreviewMessage");
  const showPreviewMessage = (message, loading = false) => {
    previewMessage.innerHTML = loading
      ? '<i class="fa-solid fa-spinner fa-spin mr-2" aria-hidden="true"></i>'
      : "";
    previewMessage.append(document.createTextNode(message));
    previewMessage.classList.remove("hidden");
  };
  if (isDriveImage(file)) {
    previewPanel.classList.remove("hidden");
    showPreviewMessage("Memuat pratinjau gambar...", true);
    previewImage.classList.add("hidden");
    previewImage.removeAttribute("src");
    try {
      const accessToken = await authorizeGoogleDrive();
      const response = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
        },
      );
      if (!response.ok) {
        if (response.status === 401) clearDriveToken();
        throw new Error("Pratinjau gambar tidak dapat dimuat.");
      }
      const previewUrl = URL.createObjectURL(await response.blob());
      window.appState.drivePreviewUrl = previewUrl;
      await new Promise((resolve, reject) => {
        previewImage.onload = () => resolve();
        previewImage.onerror = () =>
          reject(new Error("Gambar tidak dapat ditampilkan."));
        previewImage.src = previewUrl;
      });
      previewImage.classList.remove("hidden");
      previewMessage.classList.add("hidden");
    } catch (error) {
      showPreviewMessage(error.message);
      showDriveApiError(error);
    }
  } else {
    previewPanel.classList.add("hidden");
    previewImage.removeAttribute("src");
  }
};

window.closeDriveDetail = function () {
  document.getElementById("modalDriveDetail")?.classList.add("hidden");
  const previewImage = document.getElementById("driveImagePreview");
  previewImage?.removeAttribute("src");
  previewImage?.classList.add("hidden");
  document.getElementById("driveImagePreviewPanel")?.classList.add("hidden");
  if (window.appState.drivePreviewUrl) {
    URL.revokeObjectURL(window.appState.drivePreviewUrl);
    window.appState.drivePreviewUrl = null;
  }
};

window.openEditDriveFile = function (fileId) {
  const file = window.appState.dokumen.find((item) => item.id === fileId);
  if (!file) return;
  document.getElementById("driveEditFileId").value = file.id;
  document.getElementById("driveEditName").value = file.name || "";
  document.getElementById("driveEditCategory").value = getDriveCategory(file);
  document.getElementById("modalEditDriveFile").classList.remove("hidden");
};

window.closeEditDriveFile = function () {
  document.getElementById("modalEditDriveFile")?.classList.add("hidden");
};

window.saveDriveFileChanges = async function (event) {
  event.preventDefault();
  const fileId = document.getElementById("driveEditFileId").value;
  const file = window.appState.dokumen.find((item) => item.id === fileId);
  const button = event.submitter;
  if (!file) return;
  setButtonLoading(button, true, "Menyimpan...");
  try {
    const accessToken = await authorizeGoogleDrive();
    const response = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size,createdTime,modifiedTime,webViewLink,description,owners(displayName,emailAddress)`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: document.getElementById("driveEditName").value.trim(),
          description: `Dokumen MBG - ${document.getElementById("driveEditCategory").value.trim()}`,
        }),
      },
    );
    const updatedFile = await response.json();
    if (!response.ok)
      throw new Error(
        updatedFile.error?.message || "Gagal mengubah file di Drive.",
      );
    await loadDriveFiles();
    closeEditDriveFile();
    showToast("Detail file berhasil diperbarui", "success");
  } catch (error) {
    showDriveApiError(error);
  } finally {
    setButtonLoading(button, false);
  }
};

window.promptDeleteDriveFile = function (fileId) {
  const file = window.appState.dokumen.find((item) => item.id === fileId);
  if (!file) return;
  window.appState.pendingDriveDelete = fileId;
  document.getElementById("driveDeleteConfirmText").textContent =
    `"${file.name}" akan dipindahkan ke Sampah dan dapat dipulihkan dari Google Drive.`;
  document.getElementById("modalConfirmDriveDelete").classList.remove("hidden");
};

window.closeDriveDeleteConfirm = function () {
  window.appState.pendingDriveDelete = null;
  document.getElementById("modalConfirmDriveDelete")?.classList.add("hidden");
};

window.deleteDriveFile = async function (event) {
  const fileId = window.appState.pendingDriveDelete;
  if (!fileId) return;
  const button = event.currentTarget;
  setButtonLoading(button, true, "Menghapus...");
  try {
    const accessToken = await authorizeGoogleDrive();
    const response = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,trashed`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ trashed: true }),
      },
    );
    if (!response.ok && response.status !== 204) {
      const result = await response.json().catch(() => ({}));
      throw new Error(
        result.error?.message || "Gagal menghapus file dari Drive.",
      );
    }
    closeDriveDeleteConfirm();
    await Promise.all([
      loadDriveFiles(),
      loadDriveQuota(accessToken),
    ]);
    showToast("File dipindahkan ke Sampah Google Drive", "success");
  } catch (error) {
    showDriveApiError(error);
  } finally {
    setButtonLoading(button, false);
  }
};

window.handleDriveFileAction = function (action, fileId) {
  if (action === "edit") window.openEditDriveFile(fileId);
  if (action === "delete") window.promptDeleteDriveFile(fileId);
};

window.handleUploadDokumen = function () {
  const form = document.getElementById("formUploadDokumen");
  if (!form) return;
  form.reset();
  document.getElementById("modalUploadDokumen").classList.remove("hidden");
};

window.closeModalUploadDokumen = function () {
  document.getElementById("modalUploadDokumen")?.classList.add("hidden");
};

window.submitUploadDokumen = async function (event) {
  event.preventDefault();
  const file = document.getElementById("inputFileDokumen")?.files?.[0];
  if (!file) {
    showToast("Pilih file yang akan diunggah", "error");
    return;
  }

  const submitButton = event.submitter;
  setButtonLoading(submitButton, true, "Mengunggah...");
  try {
    const accessToken = await authorizeGoogleDrive();
    const metadata = {
      name: file.name,
      mimeType: file.type || "application/octet-stream",
      description: `Dokumen MBG - ${document.getElementById("inputKategoriDokumen").value}`,
      parents: [window.appState.driveCurrentFolderId || DOCUMENTS_DRIVE_FOLDER_ID],
    };
    const initiate = await fetch(
      "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id,name,mimeType,size,webViewLink,createdTime",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json; charset=UTF-8",
          "X-Upload-Content-Type": metadata.mimeType,
          "X-Upload-Content-Length": String(file.size),
        },
        body: JSON.stringify(metadata),
      },
    );
    if (!initiate.ok) {
      const error = await initiate.json().catch(() => ({}));
      if (initiate.status === 401) clearDriveToken();
      throw new Error(
        error.error?.message ||
          "Gagal memulai upload. Pastikan Google Drive API aktif di Google Cloud.",
      );
    }

    const uploadUrl = initiate.headers.get("Location");
    if (!uploadUrl)
      throw new Error("Google Drive tidak mengembalikan alamat upload.");
    const uploadResponse = await fetch(uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": metadata.mimeType },
      body: file,
    });
    const driveFile = await uploadResponse.json().catch(() => ({}));
    if (uploadResponse.status === 401) clearDriveToken();
    if (!uploadResponse.ok)
      throw new Error(
        driveFile.error?.message || "Upload ke Google Drive gagal.",
      );

    window.appState.drivePage = 1;
    await loadDriveFiles(accessToken);
    try {
      await loadDriveQuota(accessToken);
    } catch (error) {
      console.warn("Google Drive quota refresh failed:", error);
    }
    showToast("Dokumen berhasil diunggah ke Google Drive", "success");
    closeModalUploadDokumen();
  } catch (error) {
    showDriveApiError(error);
  } finally {
    setButtonLoading(submitButton, false);
  }
};

const DASHBOARD_SYNC_SOURCE_NAMES = ["barang", "supplier", "stok", "menu", "po", "limbah", "surat", "pm"];

function renderDashboardSyncStatus() {
  const badge = document.getElementById("dashboardSyncStatus");
  if (!badge) return;
  const icon = badge.querySelector("i");
  const text = badge.querySelector("span");
  const sync = window.appState.dashboardSync || { sources: {}, errors: {} };
  let label = "Menyambungkan";
  let title = "Menunggu koneksi Firestore";
  let tone = "border-slate-200 bg-slate-50 text-slate-600";
  let iconClass = "fa-solid fa-rotate fa-spin text-slate-400";
  if (navigator.onLine === false) {
    label = "Offline";
    title = "Perangkat sedang offline; data terakhir yang tersedia tetap ditampilkan.";
    tone = "border-amber-200 bg-amber-50 text-amber-800";
    iconClass = "fa-solid fa-cloud-arrow-down text-amber-700";
  } else if (Object.keys(sync.errors || {}).length) {
    label = "Sync bermasalah";
    title = Object.values(sync.errors).join(" · ");
    tone = "border-rose-200 bg-rose-50 text-rose-700";
    iconClass = "fa-solid fa-triangle-exclamation text-rose-600";
  } else {
    const sources = sync.sources || {};
    const missing = DASHBOARD_SYNC_SOURCE_NAMES.some((name) => !sources[name]);
    const fromCache = Object.values(sources).some((source) => source.fromCache);
    if (sync.awaitingReconnect) {
      label = "Menyambungkan";
      title = "Perangkat kembali online; menunggu konfirmasi terbaru dari Firestore.";
      tone = "border-sky-200 bg-sky-50 text-sky-700";
      iconClass = "fa-solid fa-rotate fa-spin text-sky-700";
    } else if (missing) {
      label = "Memuat data";
      title = "Menunggu data dashboard tersambung ke Firestore.";
    } else if (fromCache) {
      label = "Memeriksa server";
      title = "Data cache tersedia; sedang memastikan versi terbaru dari Firestore.";
      tone = "border-amber-200 bg-amber-50 text-amber-800";
      iconClass = "fa-solid fa-arrows-rotate fa-spin text-amber-700";
    } else {
      const time = sync.lastRemoteSyncAt ? new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit" }).format(sync.lastRemoteSyncAt) : "";
      label = "Realtime aktif";
      title = time ? `Listener Firestore aktif. Konfirmasi server terakhir pukul ${time}.` : "Listener Firestore aktif dan mengikuti perubahan data.";
      tone = "border-emerald-200 bg-emerald-50 text-emerald-700";
      iconClass = "fa-solid fa-circle-check text-emerald-700";
    }
  }
  badge.className = `inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[10px] font-semibold ${tone}`;
  badge.title = title;
  if (icon) icon.className = iconClass;
  if (text) text.textContent = label;
}

function recordDashboardSyncSnapshot(sourceName, snapshot) {
  const sync = window.appState.dashboardSync || (window.appState.dashboardSync = { sources: {}, errors: {}, lastRemoteSyncAt: null });
  const hasDataChanges = snapshot.docChanges({ includeMetadataChanges: false }).length > 0;
  const metadataOnly = Boolean(sync.sources[sourceName]?.received && !hasDataChanges);
  sync.sources[sourceName] = { received: true, fromCache: Boolean(snapshot.metadata?.fromCache), hasPendingWrites: Boolean(snapshot.metadata?.hasPendingWrites) };
  delete sync.errors[sourceName];
  if (!snapshot.metadata?.fromCache && !snapshot.metadata?.hasPendingWrites) {
    sync.lastRemoteSyncAt = new Date();
    sync.awaitingReconnect = false;
  }
  renderDashboardSyncStatus();
  return metadataOnly;
}

function recordDashboardSyncError(sourceName, error) {
  const sync = window.appState.dashboardSync || (window.appState.dashboardSync = { sources: {}, errors: {}, lastRemoteSyncAt: null });
  sync.errors[sourceName] = error?.code === "permission-denied" ? `Izin ${sourceName} ditolak` : `Data ${sourceName} gagal dimuat`;
  renderDashboardSyncStatus();
}

function setupDashboardSyncStatus() {
  if (window.dashboardSyncStatusSetup) return;
  window.dashboardSyncStatusSetup = true;
  window.addEventListener("offline", renderDashboardSyncStatus);
  window.addEventListener("online", () => {
    if (window.appState.dashboardSync) window.appState.dashboardSync.awaitingReconnect = true;
    renderDashboardSyncStatus();
  });
  renderDashboardSyncStatus();
}

function setupFirestoreListeners() {
  window.appState.dashboardSync = { sources: {}, errors: {}, lastRemoteSyncAt: null, awaitingReconnect: false };
  renderDashboardSyncStatus();
  window.appState.barangLoaded = false;
  window.appState.inventoryLoaded = false;
  window.appState.suppliersLoaded = false;
  window.appState.pmsLoaded = false;
  window.appState.pmsError = "";
  window.appState.pmDailyHistoryLoaded = false;
  window.appState.pmDailyHistoryError = "";
  window.appState.schoolDeliveryRecordsLoaded = false;
  window.appState.schoolDeliveryRecordsError = "";
  window.appState.suppliersError = "";
  window.appState.menusLoaded = false;
  window.appState.purchaseOrders = [];
  window.appState.purchaseOrdersLoaded = !document.getElementById("menuTableBody") && !document.getElementById("dashboardActivityPanel");
  window.appState.purchaseOrdersError = "";
  window.appState.limbahLoaded = false;
  window.appState.sppLettersLoaded = false;
  if (document.getElementById("driverDistributionPanel") || document.getElementById("adminBeritaAcaraPanel") || document.getElementById("distributionHistoryPanel")) {
    onSnapshot(collection(db, "school_delivery_records"), (snapshot) => {
      window.appState.schoolDeliveryRecords = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
      window.appState.schoolDeliveryRecordsLoaded = true;
      window.appState.schoolDeliveryRecordsError = "";
      window.renderSchoolDeliveryHistory?.();
      renderAdminBeritaAcaraPanel();
      renderAdminBeritaAcaraDashboardAlert();
      renderDashboardOperationsPanels();
      const modal = document.getElementById("driverDistributionModal");
      if (modal?.dataset.driverId) window.openDriverDistribution?.(modal.dataset.driverId, modal.dataset.date || getLocalDateString());
    }, (error) => {
      console.warn("Status berita acara harian gagal dimuat:", error);
      window.appState.schoolDeliveryRecords = [];
      window.appState.schoolDeliveryRecordsLoaded = true;
      window.appState.schoolDeliveryRecordsError = error.code === "permission-denied"
        ? "Akses status berita acara ditolak oleh Firestore Rules."
        : "Status berita acara belum dapat dimuat.";
      window.renderSchoolDeliveryHistory?.();
      renderAdminBeritaAcaraPanel();
      renderAdminBeritaAcaraDashboardAlert();
      renderDashboardOperationsPanels();
    });
  }
  if (document.getElementById("dashboardTaskCenter")) {
    window.appState.dashboardAuditLoaded = false;
    onSnapshot(query(collection(db, "audit_logs"), orderBy("createdAt", "desc"), limit(30)), (snapshot) => {
      window.appState.dashboardAuditLogs = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
      window.appState.dashboardAuditLoaded = true;
      renderDashboardAuditModal();
    }, (error) => {
      console.warn("Jejak perubahan gagal dimuat:", error);
      window.appState.dashboardAuditLogs = [];
      window.appState.dashboardAuditLoaded = true;
      renderDashboardAuditModal();
    });
  }
  renderMasterBarangTable();
  renderBarangTable();
  renderSupplierTable();
  renderPMCards();
  renderMenuTable();
  renderAdminPosterPanel();
  renderMenuPMSummary();
  renderLimbahTable();
  renderAdminPwaDashboard();
  renderAdminPwaStock();
  renderSppLetters();
  if ((location.pathname.split("/").pop() || "") === "absensi.html") {
    window.appState.attendanceLoaded = false;
    window.appState.attendanceCollectionsLoaded = [];
    const attendanceCollections = [
      ["attendance_volunteers", "attendanceVolunteers"],
      ["attendance_divisions", "attendanceDivisions"],
      ["attendance_records", "attendanceRecords"],
    ];
    attendanceCollections.forEach(([collectionName, stateKey]) => {
      onSnapshot(
        collection(db, collectionName),
        (snapshot) => {
          window.appState[stateKey] = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
          if (collectionName === "attendance_divisions") {
            const divisionsById = new Map(window.appState.attendanceDivisions.map((division) => [String(division.id), division]));
            window.appState.attendanceVolunteers = (window.appState.attendanceVolunteers || []).map((person) => {
              const division = divisionsById.get(String(person.divisionId || ""));
              const legacyShift = division?.shifts?.find((shift) => String(shift.id) === String(person.shiftId)) || division?.shifts?.[0];
              return division ? { ...person, workStart: division.start || legacyShift?.start || person.workStart || "", workEnd: division.end || legacyShift?.end || person.workEnd || "", dailySalary: Number(division.dailySalary ?? person.dailySalary ?? 0) } : person;
            });
          }
          if (!window.appState.attendanceCollectionsLoaded.includes(collectionName)) window.appState.attendanceCollectionsLoaded.push(collectionName);
          window.appState.attendanceLoaded = attendanceCollections.every(([name]) => window.appState.attendanceCollectionsLoaded.includes(name));
          window.renderAbsensiPage?.();
          renderDashboardOperationsPanels();
        },
        (error) => {
          console.warn(`Absensi ${collectionName} gagal dimuat:`, error);
          window.appState[stateKey] = [];
          if (!window.appState.attendanceCollectionsLoaded.includes(collectionName)) window.appState.attendanceCollectionsLoaded.push(collectionName);
          window.appState.attendanceLoaded = attendanceCollections.every(([name]) => window.appState.attendanceCollectionsLoaded.includes(name));
          window.appState.attendanceError = error.code === "permission-denied"
            ? "Akses data absensi ditolak. Periksa aturan Firestore attendance_."
            : "Data absensi gagal dimuat. Periksa koneksi lalu muat ulang halaman.";
          window.renderAbsensiPage?.();
          renderDashboardOperationsPanels();
        },
      );
    });
    onSnapshot(collection(db, "attendance_replacements"), (snapshot) => {
      window.appState.attendanceReplacements = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
      window.appState.attendanceReplacementLoadError = "";
      window.appState.attendanceReplacementsLoaded = true;
      renderDashboardOperationsPanels();
      window.renderAbsensiPage?.();
    }, (error) => {
      console.warn("Data penggantian absensi gagal dimuat:", error);
      window.appState.attendanceReplacements = [];
      window.appState.attendanceReplacementsLoaded = true;
      renderDashboardOperationsPanels();
      window.appState.attendanceReplacementLoadError = error.code === "permission-denied" ? "Izin melihat data penggantian ditolak oleh Firestore Rules." : "Data penggantian belum dapat dimuat.";
      window.renderAbsensiPage?.();
    });
  }
  if (
    isMasterBarangPage() ||
    document.getElementById("formBarang") ||
    document.getElementById("sppFormModal") ||
    document.getElementById("purchaseOrderModal")
  ) {
    window.appState.masterBarangLoaded = false;
    window.appState.masterBarangError = "";
    onSnapshot(
      collection(db, "master_items"),
      (snapshot) => {
        window.appState.masterBarang = snapshot.docs.map((itemDoc) => ({
          id: itemDoc.id,
          ...itemDoc.data(),
        }));
        window.appState.masterBarangLoaded = true;
        window.appState.masterBarangError = "";
        renderMasterBarangTable();
        window.refreshMasterBarangOptions?.();
        window.refreshMasterBarangSupplierOptions?.();
        window.refreshSppDatabaseOptions?.();
        window.refreshPurchaseOrderOptions?.();
      },
      (error) => {
        console.warn("Master barang listener warning:", error);
        window.appState.masterBarang = [];
        window.appState.masterBarangLoaded = true;
        window.appState.masterBarangError =
          error.code === "permission-denied"
            ? "Akses ditolak. Publikasikan Firestore Rules untuk koleksi master_items."
            : "Master barang gagal dimuat. Periksa koneksi lalu muat ulang halaman.";
        renderMasterBarangTable();
        window.refreshMasterBarangOptions?.();
        window.refreshMasterBarangSupplierOptions?.();
        window.refreshSppDatabaseOptions?.();
        window.refreshPurchaseOrderOptions?.();
      },
    );
  }
  onSnapshot(
    doc(db, "app_settings", "organization"),
    async (snapshot) => {
      if (snapshot.exists()) {
        const settings = snapshot.data();
        window.appState.kitchenSettings = settings;
        try {
          localStorage.setItem(window.getKitchenSettingsStorageKey(), JSON.stringify(settings));
        } catch {}
        window.dispatchEvent(new Event("mbg-kitchen-settings-updated"));
        return;
      }

      // Migrate existing per-device settings once if the shared document does not exist yet.
      try {
        const cached = JSON.parse(
          localStorage.getItem(window.getKitchenSettingsStorageKey()) || "{}",
        );
        const hasSavedValues = Object.entries(cached).some(
          ([key, value]) =>
            key !== "updatedAt" &&
            key !== "updatedBy" &&
            Boolean(String(value || "").trim()),
        );
        if (hasSavedValues) {
          await setDoc(
            doc(db, "app_settings", "organization"),
            {
              ...cached,
              updatedAt: new Date().toISOString(),
              updatedBy: normalizeAccountEmail(window.appState.user?.email),
            },
            { merge: true },
          );
        } else {
          window.appState.kitchenSettings = {};
          window.dispatchEvent(new Event("mbg-kitchen-settings-updated"));
        }
      } catch (error) {
        console.warn("Kitchen settings migration warning:", error);
        window.appState.kitchenSettings = null;
        window.dispatchEvent(new Event("mbg-kitchen-settings-updated"));
      }
    },
    (error) => {
      console.warn("Kitchen settings listener warning:", error);
      window.appState.kitchenSettings = null;
      window.dispatchEvent(new Event("mbg-kitchen-settings-updated"));
    },
  );
  onSnapshot(
    doc(db, "attendance_config", "organization"),
    (snapshot) => {
      window.appState.attendanceConfig = snapshot.exists() ? snapshot.data() : null;
      const periodStart = String(window.appState.attendanceConfig?.periodStart || "");
      const periodEnd = String(window.appState.attendanceConfig?.periodEnd || "");
      if (isAdminRole() && periodStart && periodEnd) {
        const mirrorKey = `${periodStart}|${periodEnd}`;
        if (window.appState.mirroredAttendancePeriod !== mirrorKey) {
          window.appState.mirroredAttendancePeriod = mirrorKey;
          setDoc(doc(db, "app_settings", "organization"), {
            periodStart,
            periodEnd,
            periodUpdatedAt: window.appState.attendanceConfig.updatedAt || new Date().toISOString(),
          }, { merge: true }).catch((error) => {
            console.warn("Sinkronisasi periode untuk aplikasi PIC gagal:", error);
          });
        }
      }
      updateDashboardAttendancePeriod();
      updateDashboardProcurementSummary();
      renderAdminPwaDashboard();
      renderPMCards();
      syncPMSchoolIncentiveHistory();
      window.dispatchEvent(new Event("mbg-attendance-config-updated"));
    },
    (error) => {
      console.warn("Attendance configuration listener warning:", error);
      window.appState.attendanceConfig = null;
      renderAdminPwaDashboard();
      window.dispatchEvent(new Event("mbg-attendance-config-updated"));
    },
  );
  window.appState.driversLoaded = !isAdminRole();
  window.appState.attendanceDriversLoaded = !isAdminRole();
  window.appState.driversError = "";
  if (isAdminRole()) {
    window.appState.driversLoaded = false;
    window.appState.attendanceDriversLoaded = false;
    let driverDocumentsLoaded = false;
    let attendanceDriverDocumentsLoaded = false;
    const refreshDriverDirectory = () => {
      window.appState.driversLoaded = driverDocumentsLoaded && attendanceDriverDocumentsLoaded;
      renderPMDriverOptions();
      renderDriverDistributionDashboard();
    };
    onSnapshot(
      collection(db, "drivers"),
      (snapshot) => {
        window.appState.drivers = snapshot.docs.map((driverDoc) => ({ id: driverDoc.id, ...driverDoc.data() }));
        driverDocumentsLoaded = true;
        window.appState.driversError = "";
        refreshDriverDirectory();
      },
      (error) => {
        console.warn("Driver profiles listener warning:", error);
        window.appState.drivers = [];
        driverDocumentsLoaded = true;
        window.appState.driversError = "Data driver gagal dimuat. Periksa akses Firestore.";
        refreshDriverDirectory();
      },
    );
    onSnapshot(
      collection(db, "attendance_volunteers"),
      (snapshot) => {
        window.appState.attendanceDrivers = snapshot.docs
          .map((personDoc) => ({ id: personDoc.id, ...personDoc.data() }))
          .filter((person) => String(person.divisionName || "").trim().toLowerCase() === "driver" && person.active !== false && person.email);
        attendanceDriverDocumentsLoaded = true;
        refreshDriverDirectory();
      },
      (error) => {
        console.warn("Driver dari daftar relawan gagal dimuat:", error);
        window.appState.attendanceDrivers = [];
        attendanceDriverDocumentsLoaded = true;
        refreshDriverDirectory();
      },
    );
  }
  onSnapshot(
    collection(db, "mbg_items"),
    { includeMetadataChanges: true },
    (snapshot) => {
      if (recordDashboardSyncSnapshot("barang", snapshot)) return;
      const items = [];
      snapshot.forEach((itemDoc) => {
        if (legacyDummyBarangIds.has(itemDoc.id)) {
          deleteDoc(itemDoc.ref).catch(() => {});
          return;
        }
        items.push({ id: itemDoc.id, ...itemDoc.data() });
      });
      window.appState.barang = items;
      window.appState.barangLoaded = true;
      ensureInventorySeededFromPlanningItems(items);
      window.refreshSppDatabaseOptions?.();
      renderBarangTable();
      renderStockTable();
      renderAdminArrivalPage();
      renderAdminPwaDashboard();
      renderAdminPwaStock();
      updateDashboardMetrics();
    },
    (err) => {
      recordDashboardSyncError("barang", err);
      console.warn("Firestore listener warning:", err);
      window.appState.barang = [];
      window.appState.barangLoaded = true;
      window.refreshSppDatabaseOptions?.();
      renderBarangTable();
      renderStockTable();
      renderAdminArrivalPage();
      renderAdminPwaDashboard();
      renderAdminPwaStock();
      updateDashboardMetrics();
    },
  );

  if (
    isOperationalPage() ||
    document.getElementById("adminArrivalList") ||
    document.getElementById("sppSupplierRows") ||
    document.getElementById("dashboardPurchaseOperational")
  ) {
    window.appState.barangOperasionalLoaded = false;
    window.appState.barangOperasionalError = "";
    onSnapshot(
      collection(db, "operational_items"),
      (snapshot) => {
        window.appState.barangOperasional = snapshot.docs.map((itemDoc) => ({
          id: itemDoc.id,
          ...itemDoc.data(),
        }));
        window.appState.barangOperasionalLoaded = true;
        window.appState.barangOperasionalError = "";
        updateDashboardProcurementSummary();
        renderBarangTable();
        renderAdminArrivalPage();
        window.refreshSppDatabaseOptions?.();
        const sppFormModal = document.getElementById("sppFormModal");
        if (sppFormModal && !sppFormModal.classList.contains("hidden"))
          window.loadSppDatabaseProductPhotos?.();
        renderDashboardOperationsPanels();
      },
      (error) => {
        console.warn("Operational items listener warning:", error);
        window.appState.barangOperasional = [];
        window.appState.barangOperasionalLoaded = true;
        window.appState.barangOperasionalError =
          error.code === "permission-denied"
            ? "Akses ditolak. Pastikan aturan Firestore operational_items sudah dipublikasikan dan akun Anda aktif."
            : "Data operasional gagal dimuat. Periksa koneksi lalu muat ulang halaman.";
        updateDashboardProcurementSummary();
        renderBarangTable();
        renderAdminArrivalPage();
        window.refreshSppDatabaseOptions?.();
        renderDashboardOperationsPanels();
      },
    );
  }

  onSnapshot(
    collection(db, "suppliers"),
    { includeMetadataChanges: true },
    (snapshot) => {
      if (recordDashboardSyncSnapshot("supplier", snapshot)) return;
      const items = [];
      snapshot.forEach((doc) => items.push({ id: doc.id, ...doc.data() }));
      window.appState.suppliers = items;
      window.appState.suppliersLoaded = true;
      window.appState.suppliersError = "";
      window.refreshSppDatabaseOptions?.();
      window.refreshMasterBarangSupplierOptions?.();
      window.refreshPurchaseOrderOptions?.();
      renderMasterBarangTable();
      renderSupplierTable();
      updateDashboardMetrics();
    },
    (err) => {
      recordDashboardSyncError("supplier", err);
      console.warn("Supplier Firestore listener warning:", err);
      window.appState.suppliers = [];
      window.appState.suppliersLoaded = true;
      window.appState.suppliersError =
        err.code === "permission-denied"
          ? "Akses supplier ditolak. Periksa aturan Firestore suppliers."
          : "Data supplier gagal dimuat. Periksa koneksi lalu muat ulang halaman.";
      window.refreshSppDatabaseOptions?.();
      window.refreshMasterBarangSupplierOptions?.();
      window.refreshPurchaseOrderOptions?.();
      renderMasterBarangTable();
      renderSupplierTable();
      updateDashboardMetrics();
    },
  );

  onSnapshot(
    collection(db, "inventory_items"),
    { includeMetadataChanges: true },
    (snapshot) => {
      if (recordDashboardSyncSnapshot("stok", snapshot)) return;
      window.appState.inventoryItems = snapshot.docs.map((itemDoc) => ({
        id: itemDoc.id,
        ...itemDoc.data(),
      }));
      window.appState.inventoryLoaded = true;
      renderStockTable();
      renderAdminPwaStock();
      renderAdminPwaDashboard();
      renderDashboardOperationsPanels();
    },
    (error) => {
      recordDashboardSyncError("stok", error);
      console.warn("Inventory listener warning:", error);
      window.appState.inventoryItems = [];
      window.appState.inventoryLoaded = true;
      renderStockTable();
      renderAdminPwaStock();
      renderAdminPwaDashboard();
      renderDashboardOperationsPanels();
    },
  );

  onSnapshot(
    collection(db, "menus"),
    { includeMetadataChanges: true },
    (snapshot) => {
      if (recordDashboardSyncSnapshot("menu", snapshot)) return;
      window.appState.menus = snapshot.docs.map((menuDoc) => ({
        id: menuDoc.id,
        ...menuDoc.data(),
      }));
      window.appState.menusLoaded = true;
      renderMenuTable();
      renderAdminPosterPanel();
      renderDashboardOperationsPanels();
    },
    (err) => {
      recordDashboardSyncError("menu", err);
      console.warn("Menu Firestore listener warning:", err);
      window.appState.menus = [];
      window.appState.menusLoaded = true;
      renderMenuTable();
      renderAdminPosterPanel();
      renderDashboardOperationsPanels();
      showToast("Data menu gagal dimuat dari Firebase", "error");
    },
  );

  if (document.getElementById("menuTableBody") || document.getElementById("dashboardActivityPanel")) {
    onSnapshot(
      collection(db, "purchase_orders"),
      { includeMetadataChanges: true },
      (snapshot) => {
        if (recordDashboardSyncSnapshot("po", snapshot)) return;
        window.appState.purchaseOrders = snapshot.docs.map((orderDoc) => ({
          id: orderDoc.id,
          ...orderDoc.data(),
        }));
        window.appState.purchaseOrdersLoaded = true;
        window.appState.purchaseOrdersError = "";
        renderMenuTable();
        renderDashboardOperationsPanels();
      },
      (error) => {
        recordDashboardSyncError("po", error);
        console.warn("Purchase order listener warning:", error);
        window.appState.purchaseOrders = [];
        window.appState.purchaseOrdersLoaded = true;
        window.appState.purchaseOrdersError =
          error.code === "permission-denied"
            ? "Akses rincian PO ditolak. Periksa aturan Firestore purchase_orders."
            : "Rincian PO gagal dimuat. Periksa koneksi lalu muat ulang halaman.";
        renderMenuTable();
        renderDashboardOperationsPanels();
        showToast(window.appState.purchaseOrdersError, "error");
      },
    );
  }

  onSnapshot(
    collection(db, "limbah"),
    { includeMetadataChanges: true },
    (snapshot) => {
      if (recordDashboardSyncSnapshot("limbah", snapshot)) return;
      window.appState.limbah = snapshot.docs.map((limbahDoc) => ({
        id: limbahDoc.id,
        ...limbahDoc.data(),
      }));
      window.appState.limbahLoaded = true;
      renderLimbahTable();
      renderDashboardOperationsPanels();
    },
    (error) => {
      recordDashboardSyncError("limbah", error);
      console.warn("Limbah Firestore listener warning:", error);
      window.appState.limbah = [];
      window.appState.limbahLoaded = true;
      renderLimbahTable();
      renderDashboardOperationsPanels();
      showToast("Data limbah gagal dimuat dari Firebase", "error");
    },
  );

  onSnapshot(
    collection(db, "payment_letters"),
    { includeMetadataChanges: true },
    (snapshot) => {
      if (recordDashboardSyncSnapshot("surat", snapshot)) return;
      window.appState.sppLetters = snapshot.docs
        .filter(
          (letterDoc) => !letterDoc.id.startsWith("__spp_sequence_"),
        )
        .map((letterDoc) => ({
          id: letterDoc.id,
          ...letterDoc.data(),
        }));
      window.appState.sppLettersLoaded = true;
      window.updateSppLetterNumberPreview?.();
      renderSppLetters();
      renderDashboardOperationsPanels();
    },
    (error) => {
      recordDashboardSyncError("surat", error);
      console.warn("Payment letter Firestore listener warning:", error);
      window.appState.sppLetters = [];
      window.appState.sppLettersLoaded = true;
      renderSppLetters(error);
      renderDashboardOperationsPanels();
    },
  );

  onSnapshot(
    collection(db, "pms"),
    { includeMetadataChanges: true },
    (snapshot) => {
      if (recordDashboardSyncSnapshot("pm", snapshot)) return;
      const items = [];
      snapshot.forEach((doc) => items.push({ id: doc.id, ...doc.data() }));
      window.appState.pms = items;
      window.appState.pmsLoaded = true;
      window.appState.pmsError = "";
      syncPMSchoolIncentiveHistory();
      renderPMCards();
      updateActivePmBastCount();
      updateDashboardMetrics();
      renderMenuPMSummary();
      renderAdminPwaDashboard();
      window.updatePurchaseOrderPMValues?.();
      renderDriverDistributionDashboard();
    },
    (error) => {
      recordDashboardSyncError("pm", error);
      console.warn("PM Firestore listener warning:", error);
      window.appState.pms = [];
      window.appState.pmsLoaded = true;
      window.appState.pmsError =
        error.code === "permission-denied"
          ? "Akses data PM ditolak. Periksa aturan Firestore pms."
          : "Data PM gagal dimuat. Periksa koneksi lalu muat ulang halaman.";
      renderPMCards();
      updateActivePmBastCount();
      updateDashboardMetrics();
      renderMenuPMSummary();
      renderAdminPwaDashboard();
      window.updatePurchaseOrderPMValues?.();
      renderDriverDistributionDashboard();
    },
  );

  onSnapshot(
    collection(db, "pm_daily_history"),
    (snapshot) => {
      window.appState.pmDailyHistory = snapshot.docs.map((item) => ({
        id: item.id,
        ...item.data(),
      }));
      window.appState.pmDailyHistoryLoaded = true;
      window.appState.pmDailyHistoryError = "";
      syncPMSchoolIncentiveHistory();
      renderPMHistory();
      renderPMCards();
      renderAdminBeritaAcaraPanel();
      renderAdminBeritaAcaraDashboardAlert();
      renderAdminPwaDashboard();
      renderMenuPMSummary();
      updateDashboardProcurementSummary();
      window.updatePurchaseOrderPMValues?.();
      window.renderSchoolDeliveryHistory?.();
      renderDashboardOperationsPanels();
    },
    (error) => {
      console.warn("PM daily history listener warning:", error);
      window.appState.pmDailyHistory = [];
      window.appState.pmDailyHistoryLoaded = true;
      window.appState.pmDailyHistoryError =
        error.code === "permission-denied"
          ? "Akses rekap PM ditolak. Periksa aturan Firestore pm_daily_history."
          : "Rekap PM gagal dimuat. Periksa koneksi lalu muat ulang halaman.";
      renderPMHistory(error);
      renderAdminBeritaAcaraPanel();
      renderAdminBeritaAcaraDashboardAlert();
      renderMenuPMSummary();
      updateDashboardProcurementSummary();
      window.updatePurchaseOrderPMValues?.();
      window.renderSchoolDeliveryHistory?.();
      renderDashboardOperationsPanels();
    },
  );
}

async function ensureInventorySeededFromPlanningItems(items) {
  const migrationRef = doc(db, "app_metadata", "inventory_seed_v1");
  try {
    const migration = await getDoc(migrationRef);
    if (migration.exists()) return;
    const groupedItems = new Map();
    items
      .filter(
        (item) =>
          Number(item.datang || 0) > 0 ||
          (Array.isArray(item.stockHistory) && item.stockHistory.length > 0),
      )
      .forEach((item) => {
        const key = `${String(item.nama || item.name || "Barang")
          .trim()
          .toLocaleLowerCase("id-ID")}::${String(item.satuan || "unit")
          .trim()
          .toLocaleLowerCase("id-ID")}`;
        groupedItems.set(key, [...(groupedItems.get(key) || []), item]);
      });
    for (const group of groupedItems.values()) {
      const first = group[0];
      const inventoryId = getInventoryDocumentId(
        first.nama || first.name || "Barang",
        first.satuan || "unit",
      );
      const inventoryRef = doc(db, "inventory_items", inventoryId);
      const existing = await getDoc(inventoryRef);
      if (existing.exists()) continue;
      const sourceEvents = group
        .flatMap((item) => {
          const history = Array.isArray(item.stockHistory)
            ? [...item.stockHistory]
            : [];
          if (!history.length) return [];
          history.sort((a, b) =>
            String(a.createdAt || a.date || "").localeCompare(
              String(b.createdAt || b.date || ""),
            ),
          );
          const firstEntry = history[0];
          const inferredOpening =
            firstEntry.stockBefore != null
              ? Number(firstEntry.stockBefore)
              : firstEntry.type === "masuk"
                ? Number(firstEntry.stockAfter || 0) -
                  Number(firstEntry.quantity || 0)
                : firstEntry.type === "keluar"
                  ? Number(firstEntry.stockAfter || 0) +
                    Number(firstEntry.quantity || 0)
                  : Number(firstEntry.stockAfter || 0) -
                    Number(firstEntry.difference || 0);
          return history.map((entry, index) => ({
            ...entry,
            _sourceOpening: index === 0 ? inferredOpening : 0,
          }));
        })
        .sort((a, b) =>
          String(a.createdAt || a.date || "").localeCompare(
            String(b.createdAt || b.date || ""),
          ),
        );
      let balance =
        group.reduce(
          (sum, item) =>
            sum +
            (Array.isArray(item.stockHistory) && item.stockHistory.length
              ? 0
              : Number(item.datang || 0)),
          0,
        ) +
        sourceEvents.reduce(
          (sum, entry) => sum + Number(entry._sourceOpening || 0),
          0,
        );
      const stockHistory = [];
      for (const sourceEvent of sourceEvents) {
        const { _sourceOpening, ...entry } = sourceEvent;
        const before = balance;
        const delta =
          entry.type === "masuk"
            ? Number(entry.quantity || 0)
            : entry.type === "keluar"
              ? -Number(entry.quantity || 0)
              : Number(entry.difference || 0);
        balance += delta;
        stockHistory.push({
          ...entry,
          stockBefore: before,
          stockAfter: balance,
          ...(entry.type === "opname" ? { physicalStock: balance } : {}),
        });
      }
      const currentBalance = group.reduce(
        (sum, item) => sum + Number(item.datang || 0),
        0,
      );
      if (!stockHistory.length && currentBalance > 0) {
        const date = getLocalDateString();
        stockHistory.push({
          type: "masuk",
          quantity: currentBalance,
          stockBefore: 0,
          stockAfter: currentBalance,
          date,
          note: "Saldo awal hasil pemisahan stok",
          createdAt: new Date().toISOString(),
        });
      } else if (Math.abs(balance - currentBalance) > 0.000001) {
        const difference = currentBalance - balance;
        const date = getLocalDateString();
        stockHistory.push({
          type: "opname",
          quantity: Math.abs(difference),
          difference,
          physicalStock: currentBalance,
          stockBefore: balance,
          stockAfter: currentBalance,
          date,
          note: "Penyesuaian saldo saat pemisahan data stok",
          createdAt: new Date().toISOString(),
        });
      }
      await setDoc(inventoryRef, {
        nama: first.nama || first.name || "Barang",
        tipe: first.tipe || "Umum",
        satuan: first.satuan || "unit",
        datang: currentBalance,
        stockHistory,
        sourcePlanningItemIds: group.map((item) => String(item.id)),
      });
    }
    await setDoc(migrationRef, {
      complete: true,
      completedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.warn("Initial stock catalog copy failed:", error);
  }
}

function createTenantFirebaseServices(config) {
  if (!config || typeof config !== "object") throw new Error("Konfigurasi Firebase tenant belum tersedia.");
  const required = ["apiKey", "authDomain", "projectId", "appId"];
  if (required.some((key) => !String(config[key] || "").trim()))
    throw new Error("Konfigurasi Firebase tenant belum lengkap. Minta admin memeriksa Firebase tenant.");
  if (!/^[a-z0-9-]+$/.test(String(config.projectId)))
    throw new Error("Project ID Firebase tenant tidak valid.");
  const appName = `mbg-tenant-${config.projectId}`;
  const tenantApp = getApps().find((candidate) => candidate.name === appName)
    || initializeApp({
      apiKey: config.apiKey,
      authDomain: config.authDomain,
      projectId: config.projectId,
      ...(config.storageBucket ? { storageBucket: config.storageBucket } : {}),
      ...(config.messagingSenderId ? { messagingSenderId: config.messagingSenderId } : {}),
      appId: config.appId,
      ...(config.measurementId ? { measurementId: config.measurementId } : {}),
    }, appName);
  const tenantProvider = new GoogleAuthProvider();
  tenantProvider.addScope("https://www.googleapis.com/auth/drive");
  return { app: tenantApp, db: getFirestore(tenantApp), auth: getAuth(tenantApp), provider: tenantProvider };
}

function tenantAccountReady(account) {
  const expiryValue = account?.websiteExpiresAt || account?.premiumExpiresAt;
  const expiry = expiryValue?.toDate?.() || (expiryValue ? new Date(expiryValue) : null);
  const withinValidity = !expiry || (!Number.isNaN(expiry.getTime()) && expiry.getTime() > Date.now());
  const config = account?.tenantFirebaseConfig;
  const firebaseStatus = account?.tenantFirebaseStatus || (config?.projectId ? "active" : "not_configured");
  return account?.active === true
    && account?.plan === "premium"
    && account?.hostingStatus === "ready"
    && firebaseStatus === "active"
    && withinValidity
    && Boolean(config?.apiKey && config?.authDomain && config?.projectId && config?.appId);
}

function tenantAccountUnavailableState(account) {
  const expiryValue = account?.websiteExpiresAt || account?.premiumExpiresAt;
  const expiry = expiryValue?.toDate?.() || (expiryValue ? new Date(expiryValue) : null);
  if (expiry && !Number.isNaN(expiry.getTime()) && expiry.getTime() <= Date.now()) {
    return {
      title: "Masa berlaku website berakhir",
      message: `Masa berlaku website berakhir pada ${new Intl.DateTimeFormat("id-ID", { dateStyle: "long" }).format(expiry)}. Hubungi admin untuk memperpanjang layanan.`,
      icon: "fa-calendar-xmark",
    };
  }
  if (account?.active !== true) return { title: "Akses website dinonaktifkan", message: "Akun website ini sedang dinonaktifkan. Hubungi admin untuk bantuan.", icon: "fa-user-lock" };
  if (account?.plan !== "premium") return { title: "Paket Premium diperlukan", message: "Akun ini memerlukan paket Premium untuk membuka aplikasi pengelolaan.", icon: "fa-gem" };
  if (account?.hostingStatus !== "ready") return { title: "Website masih disiapkan", message: "Admin masih perlu menyelesaikan persiapan website sebelum aplikasi dapat dibuka.", icon: "fa-globe" };
  const config = account?.tenantFirebaseConfig;
  const firebaseStatus = account?.tenantFirebaseStatus || (config?.projectId ? "active" : "not_configured");
  if (firebaseStatus !== "active") return { title: "Database website belum aktif", message: "Status Firebase website belum aktif. Hubungi admin untuk memeriksa konfigurasi database.", icon: "fa-database" };
  return { title: "Konfigurasi database belum lengkap", message: "Konfigurasi Firebase website belum lengkap. Hubungi admin untuk menyelesaikan pengaturan database.", icon: "fa-database" };
}

function renderTenantSetupGate(message, title = "Database website belum siap", icon = "fa-database") {
  renderAccessGate({ denied: true });
  const gate = document.getElementById("accountAccessGate");
  if (!gate) return;
  gate.innerHTML = `<section class="w-full max-w-md rounded-3xl bg-white p-7 text-center shadow-2xl"><div class="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-700"><i class="fa-solid ${escapeHtml(icon)} text-xl"></i></div><h1 class="text-lg font-bold text-slate-800">${escapeHtml(title)}</h1><p class="mt-2 text-sm leading-6 text-slate-500">${escapeHtml(message)}</p><a href="./landing-page/console.html?view=website" class="mt-5 inline-flex items-center justify-center gap-2 rounded-xl bg-sky-600 px-5 py-3 text-sm font-semibold text-white hover:bg-sky-700">Lihat status website</a></section>`;
}

function renderTenantAccountUnavailable(account) {
  const state = tenantAccountUnavailableState(account);
  renderTenantSetupGate(state.message, state.title, state.icon);
}

function configurePrimaryFirebase() {
  activeFirebaseMode = "primary";
  activeTenantAccount = null;
  db = primaryDb;
  auth = primaryAuth;
  googleProvider = primaryGoogleProvider;
  window.firebaseConfigInfo = { ...firebaseConfig };
  try { localStorage.removeItem("mbgTenantFirebaseConfig"); } catch {}
  window.dispatchEvent(new Event("mbg-firebase-context-ready"));
}

function configureTenantFirebase(account) {
  const services = createTenantFirebaseServices(account.tenantFirebaseConfig);
  activeFirebaseMode = "tenant";
  activeTenantAccount = account;
  db = services.db;
  auth = services.auth;
  googleProvider = services.provider;
  window.firebaseConfigInfo = { ...account.tenantFirebaseConfig };
  try { localStorage.setItem("mbgTenantFirebaseConfig", JSON.stringify(account.tenantFirebaseConfig)); } catch {}
  window.dispatchEvent(new Event("mbg-firebase-context-ready"));
  return services;
}

function bindActiveAuth(authInstance) {
  activeAuthUnsubscribe?.();
  auth = authInstance;
  activeAuthUnsubscribe = authInstance.onAuthStateChanged(handleActiveAuthState);
}

async function centralAccountFor(user) {
  if (!user?.email) return null;
  const accountSnapshot = await getDoc(doc(controlDb, controlAccountCollection, normalizeAccountEmail(user.email)));
  return accountSnapshot.exists() ? { id: accountSnapshot.id, ...accountSnapshot.data() } : null;
}

async function bootstrapFirebaseRouting() {
  const controlUser = await new Promise((resolve) => {
    let unsubscribe = () => {};
    unsubscribe = controlAuth.onAuthStateChanged((user) => {
      unsubscribe();
      resolve(user);
    }, () => resolve(null));
  });
  if (controlUser) {
    try {
      const account = await centralAccountFor(controlUser);
      if (account?.role === "customer") {
        if (!tenantAccountReady(account)) {
          pendingTenantAccount = account;
          activeFirebaseMode = "tenant_pending";
          renderTenantAccountUnavailable(account);
          return;
        }
        const services = configureTenantFirebase(account);
        bindActiveAuth(services.auth);
        return;
      }
    } catch (error) {
      console.error("Gagal memeriksa konfigurasi tenant:", error);
      renderTenantSetupGate("Data akun atau konfigurasi database tenant belum dapat dibaca. Periksa koneksi dan Firestore Rules landing page.");
      return;
    }
  }
  configurePrimaryFirebase();
  bindActiveAuth(primaryAuth);
}

function handleActiveAuthState(user) {
  const validationId = ++authValidationVersion;
  if (!user) {
    accountMonitorUnsubscribe?.();
    accountMonitorUnsubscribe = null;
    window.appState.user = null;
    window.appState.access = null;
    window.appState.driveAccessToken = null;
    window.appState.driveLoaded = false;
    renderAuthHeader();
    renderGoogleDriveInfo();
    renderAdminArrivalPage();
    renderAccessGate({ denied: accessDeniedNotice });
    accessDeniedNotice = false;
    updateRoleNavigation();
    return;
  }

  window.appState.user = null;
  window.appState.access = null;
  renderAccessGate({ checking: true });
  getAccountAccess(user.email)
    .then(async (access) => {
      if (validationId !== authValidationVersion) return;
      if (
        !access ||
        access.active !== true ||
        !Object.values(USER_ROLES).includes(access.role)
      ) {
        clearDriveToken();
        window.appState.access = null;
        accessDeniedNotice = true;
        showToast(
          "Akun Google ini belum terdaftar atau sedang dinonaktifkan",
          "error",
        );
        renderAccessGate({ denied: true });
        await signOut(auth);
        return;
      }
      window.appState.user = user;
      window.appState.access = access;
      window.appState.user.role = access.role;
      window.appState.user.displayName = access.displayName || access.name || user.displayName || user.email;
      if (access.role === USER_ROLES.VOLUNTEER) {
        window.location.replace("./absensi-relawan.html");
        return;
      }
      if (access.role === USER_ROLES.SCHOOL_PIC) {
        window.location.replace("./pic-sekolah.html");
        return;
      }
      accountMonitorUnsubscribe?.();
      accountMonitorUnsubscribe =
        normalizeAccountEmail(user.email) === DESIGNATED_SUPER_ADMIN_EMAIL
          ? null
          : onSnapshot(
              doc(db, "app_users", normalizeAccountEmail(user.email)),
              async (accountDoc) => {
                if (
                  !accountDoc.exists() ||
                  accountDoc.data().active !== true ||
                  !Object.values(USER_ROLES).includes(accountDoc.data().role)
                ) {
                  accessDeniedNotice = true;
                  clearDriveToken();
                  showToast("Akses akun Anda telah dicabut", "error");
                  await signOut(auth);
                  return;
                }
                window.appState.access = {
                  email: normalizeAccountEmail(user.email),
                  ...accountDoc.data(),
                };
                renderDashboardAccountStatus();
                renderAuthHeader();
                updateRoleNavigation();
                if (!canUseCurrentPage(window.appState.access.role))
                  renderAccessGate({
                    restricted: true,
                    premiumRequired: window.appState.access?.plan !== "premium",
                  });
              },
              async (error) => {
                console.error("Pemantauan akses akun gagal:", error);
                accessDeniedNotice = true;
                await signOut(auth);
              },
            );
      renderAuthHeader();
      if (!canUseCurrentPage(access.role)) {
        updateRoleNavigation();
        renderAccessGate({
          restricted: true,
          premiumRequired: window.appState.access?.plan !== "premium",
        });
        return;
      }
      hideAccessGate();
      updateRoleNavigation();
      if (!firestoreListenersStarted) {
        firestoreListenersStarted = true;
        setupFirestoreListeners();
      }
      if (isSuperAdmin() && (document.getElementById("usersTableBody") || document.getElementById("dashboardTaskCenter")))
        setupUsersListener();
      window.appState.driveAccessToken = readDriveToken(user.uid);
      if (document.getElementById("driveStorageStatus")) {
        if (window.appState.driveAccessToken) {
          refreshDriveConnection(window.appState.driveAccessToken).catch(
            showDriveApiError,
          );
        } else {
          window.appState.dokumen = [];
          window.appState.driveLoaded = false;
          renderDriveQuota();
          renderDokumenTable();
        }
      } else {
        window.appState.dokumen = [];
        renderDriveQuota();
        renderDokumenTable();
      }
      renderGoogleDriveInfo();
      renderAdminArrivalPage();
    })
    .catch(async (error) => {
      if (validationId !== authValidationVersion) return;
      console.error("Gagal memeriksa akses akun:", error);
      accessDeniedNotice = true;
      renderAccessGate({ denied: true });
      showToast(
        "Akses akun gagal diperiksa. Pastikan Firebase Firestore Rules sudah diterapkan.",
        "error",
      );
      await signOut(auth);
    });
}

bootstrapFirebaseRouting().catch((error) => {
  console.error("Firebase tenant routing gagal dimulai:", error);
  configurePrimaryFirebase();
  bindActiveAuth(primaryAuth);
});

window.handleLoginClick = async function () {
  try {
    setDriveLoadingState(true, "Menyambungkan akun Google dan Drive...");
    let currentUser = auth.currentUser;
    let result = null;
    if (!currentUser && activeFirebaseMode === "primary" && !controlAuth.currentUser) {
      const controlResult = await signInWithPopup(controlAuth, controlGoogleProvider);
      const controlAccount = await centralAccountFor(controlResult.user);
      const googleCredential = GoogleAuthProvider.credentialFromResult(controlResult);
      if (controlAccount?.role === "customer") {
        if (!tenantAccountReady(controlAccount)) {
          pendingTenantAccount = controlAccount;
          activeFirebaseMode = "tenant_pending";
          renderTenantAccountUnavailable(controlAccount);
          return;
        }
        pendingTenantAccount = null;
        const tenantServices = configureTenantFirebase(controlAccount);
        bindActiveAuth(tenantServices.auth);
        try {
          result = googleCredential
            ? await signInWithCredential(tenantServices.auth, googleCredential)
            : await signInWithPopup(tenantServices.auth, tenantServices.provider);
        } catch (credentialError) {
          console.warn("Login tenant dengan sesi Google yang sama gagal; membuka login tenant:", credentialError);
          result = await signInWithPopup(tenantServices.auth, tenantServices.provider);
        }
      } else {
        try {
          result = googleCredential
            ? await signInWithCredential(primaryAuth, googleCredential)
            : await signInWithPopup(primaryAuth, primaryGoogleProvider);
        } catch (credentialError) {
          console.warn("Login Firebase utama dengan sesi Google yang sama gagal:", credentialError);
          result = await signInWithPopup(primaryAuth, primaryGoogleProvider);
        }
      }
    } else if (!currentUser) {
      if (activeFirebaseMode === "tenant_pending") {
        renderTenantSetupGate(pendingTenantAccount?.plan !== "premium"
          ? "Paket Premium dan konfigurasi database tenant diperlukan untuk membuka aplikasi."
          : "Admin perlu menyelesaikan konfigurasi Firebase tenant dan menandai website siap terlebih dahulu.");
        return;
      }
      result = await signInWithPopup(auth, googleProvider);
    }
    currentUser = auth.currentUser;
    const user = currentUser || result.user;
    const accountAccess = await getAccountAccess(user.email);
    if (
      !accountAccess ||
      accountAccess.active !== true ||
      !Object.values(USER_ROLES).includes(accountAccess.role)
    ) {
      clearDriveToken();
      accessDeniedNotice = true;
      await signOut(auth);
      renderAccessGate({ denied: true });
      showToast("Akun ini belum mendapat akses. Hubungi Super Admin.", "error");
      return;
    }
    if (accountAccess.role === USER_ROLES.VOLUNTEER) {
      clearDriveToken();
      window.location.assign("./absensi-relawan.html");
      return;
    }
    if (accountAccess.role === USER_ROLES.SCHOOL_PIC) {
      clearDriveToken();
      window.location.assign("./pic-sekolah.html");
      return;
    }
    const credential = result
      ? GoogleAuthProvider.credentialFromResult(result)
      : null;
    let accessToken = credential?.accessToken || "";
    if (accessToken) {
      saveDriveToken(accessToken, user.uid);
      saveDrivePermission(user.uid);
    } else if (currentUser) {
      accessToken = await authorizeGoogleDrive();
    }
    if (accessToken) {
      renderAuthHeader();
      renderGoogleDriveInfo();
      if (document.getElementById("driveStorageStatus")) {
        refreshDriveConnection(accessToken).catch(showDriveApiError);
      } else {
        window.appState.driveLoaded = true;
      }
      showToast(
        currentUser
          ? "Google Drive tersambung kembali. Login web tetap aktif."
          : "Login web dan Google Drive berhasil disambungkan",
        "success",
      );
    } else {
      showToast(
        "Login berhasil, tetapi Google belum memberikan izin Drive. Login Google sekali lagi dan setujui akses Drive.",
        "error",
      );
    }
  } catch (err) {
    window.appState.driveLoaded = false;
    renderDokumenTable();
    showDriveApiError(err);
  }
};

window.handleLogoutClick = async function () {
  await Promise.all([...new Set([auth, primaryAuth, controlAuth])].map((authInstance) =>
    authInstance.currentUser ? signOut(authInstance).catch((error) => console.warn("Sesi Firebase gagal keluar:", error)) : Promise.resolve(),
  ));
  clearDriveToken();
  showToast("Anda telah keluar dari akun", "info");
};

document.addEventListener("click", (event) => {
  const loginButton =
    event.target instanceof Element
      ? event.target.closest('[data-action="google-login"]')
      : null;
  if (!loginButton) return;
  event.preventDefault();
  window.handleLoginClick();
});

function renderAuthHeader() {
  const container = document.getElementById("authContainer");
  renderDashboardAccountStatus();
  if (!container) return;
  const user = window.appState.user;

  if (user) {
    container.innerHTML = `
      <div class="flex items-center gap-3">
        <img src="${user.photoURL || "https://placehold.co/100x100/0284c7/fff?text=U"}" class="w-8 h-8 rounded-full border-2 border-sky-500 shadow-sm">
        <div class="hidden sm:block text-left text-xs">
          <p class="font-bold text-slate-800 leading-tight">${user.displayName || "Pengguna"}</p>
          <p class="text-[10px] text-slate-400">${user.email || ""}</p>
          <p class="text-[10px] font-semibold text-sky-700">${escapeHtml(getRoleLabel())}</p>
        </div>
        <button onclick="handleLogoutClick()" class="p-2 text-slate-400 hover:text-red-600 rounded-xl transition-colors">
          <i class="fa-solid fa-right-from-bracket"></i>
        </button>
      </div>
    `;
  } else {
    container.innerHTML = `
      <button data-action="google-login" type="button" class="flex items-center gap-2 px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white font-medium text-xs rounded-xl shadow-md transition-all">
        <i class="fa-brands fa-google text-xs"></i>
        <span>Login Google</span>
      </button>
    `;
  }
}

let dashboardAccountStatusRequest = 0;

async function renderDashboardAccountStatus() {
  const status = document.getElementById("dashboardAccountStatus");
  const expiryLabel = document.getElementById("dashboardAccountExpiry");
  const planLabel = document.getElementById("dashboardAccountPlan");
  if (!status || !expiryLabel || !planLabel) return;
  const requestId = ++dashboardAccountStatusRequest;
  let account = activeTenantAccount || null;
  const firebaseAppId = String(window.firebaseConfigInfo?.appId || "").trim();
  if (!account) {
    try {
      const projectId = String(window.firebaseConfigInfo?.projectId || "").trim();
      const centralUser = controlAuth.currentUser;
      if (centralUser?.email) {
        const ownAccount = await centralAccountFor(centralUser);
        if (ownAccount?.role === "customer" && (ownAccount.tenantFirebaseAppId === firebaseAppId || ownAccount.tenantFirebaseConfig?.appId === firebaseAppId)) account = ownAccount;
      }
      if (!account && firebaseAppId && controlAuth.currentUser) {
        const linkedAccounts = await getDocs(query(
          collection(controlDb, controlAccountCollection),
          where("tenantFirebaseAppId", "==", firebaseAppId),
          limit(1),
        ));
        if (!linkedAccounts.empty) {
          const accountDoc = linkedAccounts.docs[0];
          account = { id: accountDoc.id, ...accountDoc.data() };
        }
      }
      if (!account && firebaseAppId && controlAuth.currentUser) {
        const legacyLinkedAccounts = await getDocs(query(
          collection(controlDb, controlAccountCollection),
          where("tenantFirebaseConfig.appId", "==", firebaseAppId),
          limit(1),
        ));
        if (!legacyLinkedAccounts.empty) {
          const accountDoc = legacyLinkedAccounts.docs[0];
          account = { id: accountDoc.id, ...accountDoc.data() };
        }
      }
      if (!account && projectId && controlAuth.currentUser) {
        const linkedAccounts = await getDocs(query(
          collection(controlDb, controlAccountCollection),
          where("tenantProjectId", "==", projectId),
          limit(1),
        ));
        if (!linkedAccounts.empty) {
          const accountDoc = linkedAccounts.docs[0];
          account = { id: accountDoc.id, ...accountDoc.data() };
        }
      }
    } catch (error) {
      console.warn("Status akun pusat belum dapat dimuat:", error);
    }
  }
  if (requestId !== dashboardAccountStatusRequest) return;
  account ||= window.appState.access || {};
  const isActive = account.active === true;
  status.textContent = isActive ? "Aktif" : "Tidak aktif";
  status.className = `rounded-full px-2.5 py-1 text-[10px] font-bold ${isActive ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700"}`;

  const expiryValue = account.websiteExpiresAt || account.premiumExpiresAt || account.expiresAt || "";
  const expiry = expiryValue?.toDate?.() || (expiryValue ? new Date(expiryValue) : null);
  if (expiry && !Number.isNaN(expiry.getTime())) {
    expiryLabel.textContent = new Intl.DateTimeFormat("id-ID", { dateStyle: "long" }).format(expiry);
    expiryLabel.className = `text-right text-xs font-bold ${expiry.getTime() <= Date.now() ? "text-rose-700" : "text-slate-800"}`;
  } else {
    expiryLabel.textContent = "Tidak ditentukan";
    expiryLabel.className = "text-right text-xs font-bold text-slate-500";
  }
  const plan = account.plan === "premium" ? "Premium" : account.plan ? String(account.plan).replaceAll("_", " ") : "Paket internal";
  const identity = account.displayName || account.email
    ? `${account.displayName || account.email} · ${plan}`
    : `${plan} · ${getRoleLabel(account.role)}`;
  const linkedAppId = String(account.tenantFirebaseAppId || account.tenantFirebaseConfig?.appId || (activeTenantAccount ? firebaseAppId : "")).trim();
  planLabel.innerHTML = `${escapeHtml(identity)}${linkedAppId ? `<span class="mt-1 block break-all font-normal text-slate-400">Firebase ID: ${escapeHtml(linkedAppId)}</span>` : ""}`;
}

function renderFirebaseInfo() {
  const container = document.getElementById("firebaseInfoGrid");
  if (!container) return;

  container.innerHTML = Object.entries(window.firebaseConfigInfo || {})
    .map(
      ([key, value]) => `
        <div class="bg-slate-50 border border-slate-200 rounded-xl p-4">
          <p class="text-[10px] uppercase tracking-wider font-bold text-slate-400">${key}</p>
          <p class="mt-1 text-xs font-semibold text-slate-700 break-all">${value || "-"}</p>
        </div>
      `,
    )
    .join("");
}

function renderGoogleDriveInfo() {
  const container = document.getElementById("googleDriveInfoGrid");
  if (!container) return;

  const quota = window.appState.driveQuota || {};
  const values = {
    "Status koneksi": window.appState.driveAccessToken
      ? "Terhubung"
      : window.appState.user
        ? "Login web aktif  -  sesi Google Drive perlu disambungkan"
        : "Belum login Google",
    "Akun Google":
      window.appState.user?.email || "Login Google untuk melihat akun",
    Layanan: "Google Drive API v3",
    "OAuth scope": "https://www.googleapis.com/auth/drive",
    "Pemakaian penyimpanan": quota.usage
      ? `${formatFileSize(quota.usage)}${quota.limit ? ` dari ${formatFileSize(quota.limit)}` : ""}`
      : "Login Google untuk memuat informasi kapasitas",
  };

  container.innerHTML = Object.entries(values)
    .map(
      ([key, value]) => `
        <div class="bg-slate-50 border border-slate-200 rounded-xl p-4">
          <p class="text-[10px] uppercase tracking-wider font-bold text-slate-400">${escapeHtml(key)}</p>
          <p class="mt-1 text-xs font-semibold text-slate-700 break-all">${escapeHtml(value)}</p>
        </div>
      `,
    )
    .join("");
}

function getDashboardActivityDate(value) {
  if (!value) return null;
  let date = null;
  if (value instanceof Date) date = value;
  else if (typeof value?.toDate === "function") date = value.toDate();
  else if (typeof value?.seconds === "number") date = new Date(value.seconds * 1000);
  else date = new Date(value);
  return date instanceof Date && Number.isFinite(date.getTime()) ? date : null;
}

function getDashboardRecordActivityDate(item, fallbackDate) {
  const keys = ["updatedAt", "createdAt", "modifiedTime", "recordedAt", "timestamp", "date", "tanggal", "workDate"];
  for (const key of keys) {
    const date = getDashboardActivityDate(item?.[key]);
    if (date) return date;
  }
  return fallbackDate || null;
}

function getDashboardActivityActor(item) {
  const candidate = item?.updatedByName || item?.updatedByEmail || item?.updatedBy || item?.approvedByName || item?.approvedByEmail || item?.approvedBy || item?.createdByName || item?.createdByEmail || item?.createdBy || item?.receivedByName || item?.receivedBy || item?.recordedByName || item?.recordedBy || item?.operatorName || item?.operator || item?.userName || item?.userEmail || item?.actorName || item?.actor || item?.performedBy;
  if (!candidate) return "Pelaku belum tercatat";
  if (typeof candidate === "object") {
    const label = candidate.displayName || candidate.name || candidate.email || candidate.uid;
    return label ? String(label) : "Pelaku belum tercatat";
  }
  const value = String(candidate).trim();
  const currentUser = window.appState.user;
  if (currentUser && [currentUser.uid, currentUser.email].filter(Boolean).some((entry) => String(entry).toLowerCase() === value.toLowerCase())) {
    return currentUser.displayName || currentUser.email || "Pengguna saat ini";
  }
  const matchedUser = (window.appState.users || []).find((user) => [user.id, user.uid, user.authUid, user.email].filter(Boolean).some((entry) => String(entry).toLowerCase() === value.toLowerCase()));
  if (matchedUser) return matchedUser.displayName || matchedUser.name || matchedUser.email || matchedUser.id;
  return value.includes("@") ? value : `Akun ${value.slice(0, 8)}`;
}

function getDashboardEntityLabel(value, fallback = "Data belum diisi") {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (value && typeof value === "object") return String(value.nama || value.name || value.supplierName || value.title || value.label || fallback);
  return fallback;
}

function getDashboardTaskAssigneeNames(roles = []) {
  if (!window.appState.usersLoaded) return "";
  const matchingUsers = (window.appState.users || []).filter((user) => user.active !== false && roles.includes(user.role));
  const knownNames = matchingUsers
    .map((user) => String(user.displayName || user.name || user.driverName || "").trim())
    .filter((name) => name && !name.includes("@"));
  const currentUser = window.appState.user;
  if (currentUser && roles.includes(window.appState.access?.role)) {
    const currentName = String(currentUser.displayName || currentUser.name || "").trim();
    if (currentName && !currentName.includes("@")) knownNames.push(currentName);
  }
  const names = [...new Set(knownNames)].slice(0, 3).join(", ");
  return names || "Nama belum diisi";
}

function getDashboardTaskAssignee(roles = []) {
  const roleLabels = roles.map((role) => getRoleLabel(role));
  const names = getDashboardTaskAssigneeNames(roles);
  const roleLabel = roleLabels.join(" / ") || "Admin aplikasi";
  return names ? `${roleLabel} (${names})` : roleLabel;
}

let dashboardActivityExpanded = false;

window.toggleDashboardActivityExpanded = function () {
  dashboardActivityExpanded = !dashboardActivityExpanded;
  renderDashboardOperationsPanels();
};

window.filterDashboardActivity = function (moduleName) {
  dashboardActivityExpanded = false;
  const filter = document.getElementById("dashboardActivityFilter");
  if (filter && filter.value !== moduleName) filter.value = moduleName;
  renderDashboardOperationsPanels();
};

function renderDashboardOperationsPanels() {
  const taskList = document.getElementById("dashboardTaskList");
  const activityList = document.getElementById("dashboardActivityList");
  if (!taskList || !activityList) return;

  const state = window.appState;
  const tasks = [];
  const addTask = (task, roles, assignee = "") => {
    const names = getDashboardTaskAssigneeNames(roles);
    const assigneeLabel = assignee ? (names ? `${assignee} (${names})` : assignee) : getDashboardTaskAssignee(roles);
    tasks.push({ ...task, assignee: assigneeLabel, statusLabel: task.tone === "rose" ? "Penting" : task.tone === "sky" ? "Menunggu" : "Perlu tindakan" });
  };
  if (state.barangLoaded) {
    const goods = [...state.barang, ...(state.barangOperasionalLoaded ? state.barangOperasional || [] : [])];
    const pendingAdmin = goods.filter((item) => (item.statusAdmin || "Pending") === "Pending");
    if (pendingAdmin.length) addTask({ title: "Barang belum dikonfirmasi Admin", detail: `${pendingAdmin.length} barang menunggu konfirmasi penerimaan Admin.`, count: pendingAdmin.length, href: "./barang.html", icon: "fa-boxes-stacked", tone: "amber" }, [USER_ROLES.LOGISTICS]);
    const pendingAccountant = goods.filter((item) => item.statusAdmin === "ACC" && item.statusSuperAdmin !== "ACC");
    if (pendingAccountant.length) addTask({ title: "Barang belum diverifikasi Akuntan", detail: `${pendingAccountant.length} barang yang sudah dikonfirmasi Admin menunggu verifikasi Akuntan.`, count: pendingAccountant.length, href: "./barang.html", icon: "fa-file-circle-check", tone: "sky" }, [USER_ROLES.ACCOUNTANT]);
  }
  if (state.inventoryLoaded) {
    const lowStock = getLowStockInventoryItems();
    if (lowStock.length) {
      const names = lowStock.slice(0, 2).map((item) => item.nama || item.name || "Barang").join(", ");
      addTask({ title: "Stok perlu diperiksa", detail: `${lowStock.length} barang menyentuh batas minimum${names ? `: ${names}${lowStock.length > 2 ? ", dan lainnya" : ""}` : ""}.`, count: lowStock.length, href: "./stok.html", icon: "fa-bell", tone: "rose" }, [USER_ROLES.LOGISTICS, USER_ROLES.ASLAP]);
    }
  }
  if (state.menusLoaded) {
    const today = getLocalDateString();
    const targetDates = [0, 1].map((offset) => {
      const date = new Date(`${today}T12:00:00`);
      date.setDate(date.getDate() + offset);
      return { date: getLocalDateString(date), label: offset === 0 ? "hari ini" : "besok" };
    }).filter(({ date }) => ![0, 6].includes(new Date(`${date}T12:00:00`).getDay()));
    const missingMenuDates = targetDates.filter(({ date }) => !state.menus.some((menu) => String(menu.tanggal || "").slice(0, 10) === date));
    if (missingMenuDates.length) {
      const dates = missingMenuDates.map(({ date, label }) => `${label} (${formatDateID(date)})`).join(" dan ");
      addTask({ title: "Menu belum dibuat", detail: `Belum ada menu untuk ${dates}.`, count: missingMenuDates.length, href: "./menu.html", icon: "fa-utensils", tone: "amber" }, [USER_ROLES.NUTRITIONIST]);
    }
  }
  if (state.pmDailyHistoryLoaded && !state.pmDailyHistoryError) {
    const today = getLocalDateString();
    const targetDates = [0, 1].map((offset) => {
      const date = new Date(`${today}T12:00:00`);
      date.setDate(date.getDate() + offset);
      return { date: getLocalDateString(date), label: offset === 0 ? "hari ini" : "besok" };
    }).filter(({ date }) => ![0, 6].includes(new Date(`${date}T12:00:00`).getDay()));
    const missingRecapDates = targetDates.filter(({ date }) => !(state.pmDailyHistory || []).some((record) => String(record.date || record.id || "").slice(0, 10) === date));
    if (missingRecapDates.length) {
      const dates = missingRecapDates.map(({ date, label }) => `${label} (${formatDateID(date)})`).join(" dan ");
      addTask({ title: "Rekap PM belum dibuat", detail: `Belum ada rekap PM untuk ${dates}.`, count: missingRecapDates.length, href: "./pm.html", icon: "fa-clipboard-list", tone: "amber" }, [USER_ROLES.ASLAP]);
    }
  }
  if (state.pmsLoaded) {
    const incomplete = state.pms.filter((pm) => (pm.status || "Aktif") === "Aktif" && getPMDataIssues(pm).length > 0);
    if (incomplete.length) addTask({ title: "Data PM perlu dilengkapi", detail: `${incomplete.length} PM aktif memiliki data penting yang belum lengkap.`, count: incomplete.length, href: "./pm.html", icon: "fa-hospital-user", tone: "amber" }, [USER_ROLES.ASLAP]);
    if (state.usersLoaded) {
      const accountIssues = state.pms.filter((pm) => pm.jenis !== "B3" && (pm.status || "Aktif") === "Aktif" && normalizeAccountEmailList(pm.picEmails?.length ? pm.picEmails : pm.picEmail).some((email) => getPMPicAccountState(email).label !== "Akun PIC aktif"));
      if (accountIssues.length) addTask({ title: "Akun PIC perlu dicek", detail: `${accountIssues.length} PM memiliki email PIC yang belum siap digunakan.`, count: accountIssues.length, href: "./pm.html", icon: "fa-envelope", tone: "amber" }, [USER_ROLES.ASLAP]);
    }
  }
  if (state.pmDailyHistoryLoaded && state.schoolDeliveryRecordsLoaded && !state.pmDailyHistoryError && !state.schoolDeliveryRecordsError) {
    const today = getLocalDateString();
    const recapItems = getAdminBeritaAcaraSnapshotItems(today);
    const uploadedPmIds = new Set((state.schoolDeliveryRecords || [])
      .filter((record) => record.date === today && getSchoolDeliveryFileId(record))
      .map((record) => String(record.pmId)));
    const pendingEvidence = recapItems.filter((item) => !uploadedPmIds.has(String(item.pmId)));
    if (pendingEvidence.length) {
      addTask({
        title: "Berita acara belum diunggah",
        detail: `${pendingEvidence.length} dari ${recapItems.length} sekolah dan Posyandu/B3 belum memiliki foto bukti hari ini.`,
        count: pendingEvidence.length,
        href: "./admin-penerimaan.html?tab=berita-acara",
        icon: "fa-file-circle-exclamation",
        tone: "amber",
      }, [USER_ROLES.LOGISTICS], "Admin");
    }
  }
  if (state.pmsError) addTask({ title: "Data PM gagal dimuat", detail: state.pmsError, count: "!", href: "./pm.html", icon: "fa-triangle-exclamation", tone: "rose" }, [USER_ROLES.LOGISTICS, USER_ROLES.ASLAP]);
  if (state.suppliersError) addTask({ title: "Data supplier gagal dimuat", detail: state.suppliersError, count: "!", href: "./supplier.html", icon: "fa-triangle-exclamation", tone: "rose" }, [USER_ROLES.LOGISTICS, USER_ROLES.ASLAP]);

  const taskDataReady = state.barangLoaded && state.barangOperasionalLoaded && state.inventoryLoaded && state.pmsLoaded && state.menusLoaded && state.pmDailyHistoryLoaded && state.schoolDeliveryRecordsLoaded;
  const taskCount = document.getElementById("dashboardTaskCount");
  if (taskCount) {
    taskCount.textContent = tasks.length ? `${tasks.length} tugas` : taskDataReady ? "0 tugas" : "Memuat";
    taskCount.className = `rounded-full px-2.5 py-1 text-[10px] font-bold ${tasks.length ? "bg-amber-50 text-amber-800" : taskDataReady ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`;
  }
  const toneClasses = { rose: "border-rose-100 bg-rose-50/70 text-rose-700", amber: "border-amber-100 bg-amber-50/70 text-amber-800", sky: "border-sky-100 bg-sky-50/70 text-sky-800" };
  const statusPillClasses = { rose: "bg-rose-100 text-rose-700", amber: "bg-amber-100 text-amber-800", sky: "bg-sky-100 text-sky-800" };
  if (tasks.length) {
    taskList.innerHTML = tasks.map((task) => `<a href="${task.href}" class="flex items-center gap-3 rounded-xl border px-3 py-3 transition hover:-translate-y-0.5 hover:shadow-sm ${toneClasses[task.tone] || toneClasses.sky}"><span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/80"><i class="fa-solid ${task.icon}"></i></span><span class="min-w-0 flex-1"><span class="flex flex-wrap items-center gap-1.5"><strong class="text-xs">${escapeHtml(task.title)}</strong><span class="rounded-full px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wide ${statusPillClasses[task.tone] || statusPillClasses.sky}">${escapeHtml(task.statusLabel)}</span></span><span class="mt-1 block text-[10px] leading-4 opacity-80">${escapeHtml(task.detail)}</span><span class="mt-1.5 block text-[10px] font-semibold opacity-90"><i class="fa-solid fa-user-check mr-1"></i>Penanggung jawab: ${escapeHtml(task.assignee)}</span></span><span class="shrink-0 rounded-full bg-white px-2 py-1 text-[10px] font-extrabold">${task.count}</span><i class="fa-solid fa-chevron-right text-[10px] opacity-60"></i></a>`).join("");
  } else if (!taskDataReady) {
    taskList.innerHTML = '<div class="rounded-xl border border-slate-100 bg-slate-50 px-4 py-5 text-center text-xs text-slate-500"><i class="fa-solid fa-spinner fa-spin mr-2 text-sky-700"></i>Memeriksa stok, persetujuan, dan kelengkapan PM...</div>';
  } else {
    taskList.innerHTML = '<div class="flex items-center gap-3 rounded-xl border border-emerald-100 bg-emerald-50/70 px-4 py-4"><span class="flex h-9 w-9 items-center justify-center rounded-lg bg-white text-emerald-700"><i class="fa-solid fa-check"></i></span><div><strong class="block text-xs text-emerald-900">Tidak ada tugas mendesak</strong><span class="mt-1 block text-[10px] text-emerald-800/80">Stok, persetujuan, dan data PM terlihat tertangani.</span></div></div>';
  }

  const activity = [];
  const activitySources = [
    [state.barangLoaded, state.barang], [state.suppliersLoaded, state.suppliers],
    [state.pmsLoaded, state.pms], [state.menusLoaded, state.menus],
    [state.purchaseOrdersLoaded, state.purchaseOrders], [state.limbahLoaded, state.limbah],
    [state.sppLettersLoaded, state.sppLetters],
  ];
  const activityLoading = activitySources.some(([loaded]) => !loaded);
  const addActivities = (items, moduleName, href, getName, getDetail = () => "", getDate = (item) => getDashboardRecordActivityDate(item)) => {
    (items || []).forEach((item) => {
      const date = getDate(item);
      if (!date) return;
      activity.push({ date, title: getName(item), detail: getDetail(item), actor: getDashboardActivityActor(item), moduleName, href });
    });
  };
  addActivities(state.barang, "Bahan baku", "./barang.html", (item) => `Barang ${item.nama || item.name || "tanpa nama"} diperbarui`, (item) => `Admin: ${item.statusAdmin || "Pending"} · Pengelola: ${item.statusSuperAdmin || "Pending"}`);
  addActivities(state.suppliers, "Supplier", "./supplier.html", (item) => `Supplier ${item.nama || item.name || "tanpa nama"} diperbarui`, (item) => item.kategori || item.telepon || "Data supplier");
  addActivities(state.pms, "Penerima manfaat", "./pm.html", (item) => `Data PM ${item.nama || "tanpa nama"} diperbarui`, (item) => `${item.jenis || "PM"} · ${item.lokasi || "Lokasi belum diisi"}`);
  addActivities(state.menus, "Menu & PO", "./menu.html", (item) => `Menu ${item.namaMenu || item.nama || "harian"} diperbarui`, (item) => item.tanggal ? formatDateID(String(item.tanggal).slice(0, 10)) : "Menu harian", (item) => getDashboardActivityDate(item.updatedAt || item.createdAt) || getDashboardActivityDate(item.tanggal || item.date));
  addActivities(state.purchaseOrders, "Menu & PO", "./menu.html", (item) => `PO ${item.nomor || item.number || item.id || "baru"} diperbarui`, (item) => getDashboardEntityLabel(item.supplierName || item.supplier, "Purchase order"));
  addActivities(state.limbah, "Limbah", "./limbah.html", (item) => `Data limbah ${item.nama || item.jenis || "dicatat"}`, (item) => item.tanggal ? formatDateID(String(item.tanggal).slice(0, 10)) : "Pencatatan limbah");
  addActivities(state.sppLetters, "Dokumen & LPJ", "./surat.html", (item) => `${item.type === "surat_keluar" ? "Surat keluar" : "Surat pembayaran"} ${item.number || item.nomor || "diperbarui"}`, (item) => item.supplierName || item.perihal || "Dokumen surat");
  addActivities(state.attendanceRecords, "Absensi", "./absensi.html", (item) => `Absensi ${item.volunteerName || "relawan"} dicatat`, (item) => `${item.status || "Status tercatat"}${item.workDate || item.date ? ` · ${formatDateID(String(item.workDate || item.date).slice(0, 10))}` : ""}`);
  addActivities(state.dokumen, "Dokumen & LPJ", "./dokumen.html", (item) => `Dokumen ${item.name || "diperbarui"}`, (item) => item.mimeType || "Google Drive");
  const stockEvents = (state.inventoryItems || []).flatMap((item) => (Array.isArray(item.stockHistory) ? item.stockHistory : []).map((entry) => ({ ...entry, itemName: item.nama || item.name || "Barang", itemUnit: item.satuan || "" })));
  addActivities(stockEvents, "Stok barang", "./stok.html", (entry) => `Stok ${entry.itemName} ${entry.type === "keluar" ? "keluar" : entry.type === "opname" ? "diopname" : "masuk"}`, (entry) => `${Number(entry.quantity || entry.physicalStock || 0).toLocaleString("id-ID")} ${entry.itemUnit}`);
  activity.sort((a, b) => b.date.getTime() - a.date.getTime());
  const activityFilter = document.getElementById("dashboardActivityFilter")?.value || "all";
  const normalizeModule = (value) => String(value || "").normalize("NFKC").replace(/\s+/g, " ").trim().toLocaleLowerCase("id-ID");
  const normalizedActivityFilter = normalizeModule(activityFilter);
  const filteredActivity = normalizedActivityFilter === "all"
    ? activity
    : activity.filter((entry) => normalizeModule(entry.moduleName) === normalizedActivityFilter);
  const activityExpandButton = document.getElementById("dashboardActivityExpandButton");
  if (activityExpandButton) {
    activityExpandButton.classList.toggle("hidden", filteredActivity.length <= 3);
    activityExpandButton.textContent = dashboardActivityExpanded ? "Ringkas" : `Lihat lainnya (${filteredActivity.length - 3})`;
    activityExpandButton.setAttribute("aria-expanded", String(dashboardActivityExpanded));
  }
  const recent = filteredActivity.slice(0, dashboardActivityExpanded ? 10 : 3);
  activityList.innerHTML = recent.length ? recent.map((entry) => `<a href="${entry.href}" class="flex gap-3 rounded-xl px-2 py-2 transition hover:bg-slate-50"><span class="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-sky-500 ring-4 ring-sky-50"></span><span class="min-w-0 flex-1"><strong class="block truncate text-[11px] font-semibold text-slate-700">${escapeHtml(entry.title)}</strong><span class="mt-1 block truncate text-[10px] text-slate-500">${escapeHtml(entry.moduleName)}${entry.detail ? ` · ${escapeHtml(entry.detail)}` : ""}</span><span class="mt-1 block truncate text-[10px] text-slate-500"><i class="fa-regular fa-user mr-1"></i>Oleh: ${escapeHtml(entry.actor)}</span></span><time class="shrink-0 text-[9px] text-slate-400">${escapeHtml(new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(entry.date))}</time></a>`).join("") : activityLoading ? '<div class="space-y-2.5" aria-label="Memuat aktivitas"><div class="h-10 animate-pulse rounded-xl bg-slate-100"></div><div class="h-10 animate-pulse rounded-xl bg-slate-100"></div><div class="h-10 animate-pulse rounded-xl bg-slate-100"></div></div>' : `<div class="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-xs text-slate-500"><i class="fa-regular fa-clock mb-2 block text-lg text-slate-300"></i>${activityFilter === "all" ? "Belum ada aktivitas terbaru untuk ditampilkan." : `Belum ada aktivitas pada modul ${escapeHtml(activityFilter)}.`}</div>`;
  if (document.getElementById("globalSearchModal")?.classList.contains("flex")) renderGlobalSearchResults();
}

window.openDashboardAuditModal = function () {
  const modal = document.getElementById("dashboardAuditModal");
  if (!modal) return;
  renderDashboardAuditModal();
  modal.classList.remove("hidden");
};

window.closeDashboardAuditModal = function () {
  document.getElementById("dashboardAuditModal")?.classList.add("hidden");
};

function renderDashboardAuditModal() {
  const list = document.getElementById("dashboardAuditList");
  if (!list) return;
  const rows = window.appState.dashboardAuditLogs || [];
  if (!window.appState.dashboardAuditLoaded) {
    list.innerHTML = '<div class="space-y-2" aria-label="Memuat jejak perubahan"><div class="h-16 animate-pulse rounded-xl bg-slate-100"></div><div class="h-16 animate-pulse rounded-xl bg-slate-100"></div></div>';
    return;
  }
  list.innerHTML = rows.length ? rows.map((entry) => {
    const date = entry.createdAt ? new Date(entry.createdAt) : null;
    const changes = (entry.changes || []).map((change) => `<div class="grid grid-cols-[minmax(0,1fr)_1fr] gap-2 border-t border-slate-100 py-1.5 text-[10px]"><span class="font-semibold text-slate-700">${escapeHtml(change.field)}</span><span class="text-right text-slate-500">${escapeHtml(String(change.before ?? "(belum ada)"))} <i class="fa-solid fa-arrow-right mx-1 text-[8px]"></i> ${escapeHtml(String(change.after ?? "(dihapus)"))}</span></div>`).join("");
    return `<article class="rounded-xl border border-slate-200 bg-white p-3"><div class="flex flex-wrap items-start justify-between gap-2"><div><strong class="text-xs text-slate-800">${escapeHtml(entry.action || "perubahan")} · ${escapeHtml(entry.module || "modul")}${entry.targetName ? ` · ${escapeHtml(entry.targetName)}` : ""}</strong><p class="mt-1 text-[10px] text-slate-500">${escapeHtml(entry.actorName || entry.actorEmail || "Pelaku belum tercatat")} · ${escapeHtml(entry.recordId || "")}</p></div><time class="text-[9px] text-slate-400">${date && !Number.isNaN(date.getTime()) ? escapeHtml(new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(date)) : ""}</time></div>${changes ? `<div class="mt-2">${changes}</div>` : "<p class=\"mt-2 text-[10px] text-slate-500\">Tidak ada rincian field yang tersedia.</p>"}</article>`;
  }).join("") : '<div class="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center text-xs text-slate-500">Belum ada jejak perubahan untuk data utama.</div>';
}

function makeDashboardMetricCardsNavigable() {
  const destinations = { statTotalBarang: ["./barang.html", "Buka kelola bahan baku"], statTotalSupplier: ["./supplier.html", "Buka data supplier"], statTotalPM: ["./pm.html", "Buka data penerima manfaat"], statTotalDokumen: ["./dokumen.html", "Buka dokumen dan LPJ"] };
  Object.entries(destinations).forEach(([id, [href, label]]) => {
    const metric = document.getElementById(id);
    const card = metric?.closest(".group");
    if (!card || card.dataset.dashboardLinked === "true") return;
    card.dataset.dashboardLinked = "true";
    card.setAttribute("role", "link");
    card.setAttribute("tabindex", "0");
    card.setAttribute("aria-label", label);
    card.classList.add("cursor-pointer", "focus:outline-none", "focus-visible:ring-2", "focus-visible:ring-sky-500");
    card.addEventListener("click", () => { window.location.href = href; });
    card.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); window.location.href = href; } });
  });
}

function getGlobalSearchRecords() {
  const state = window.appState;
  const records = [];
  const add = (items, kind, href, icon, titleOf, detailOf, extraOf = () => "") => {
    (items || []).forEach((item) => {
      records.push({ kind, href, icon, title: String(titleOf(item) || "Tanpa nama"), detail: String(detailOf(item) || ""), extra: String(extraOf(item) || "") });
    });
  };
  add(state.pms, "Penerima manfaat", "./pm.html", "fa-hospital-user", (item) => item.nama || `PM ${item.id}`, (item) => `${item.jenis || "PM"} · ${item.lokasi || "Lokasi belum diisi"}`, (item) => `${item.status || "Aktif"} ${item.picEmail || ""} ${Array.isArray(item.picEmails) ? item.picEmails.join(" ") : item.picEmails || ""}`);
  add(state.barang, "Bahan baku", "./barang.html", "fa-boxes-stacked", (item) => item.nama || item.name || `Barang ${item.id}`, (item) => `${item.tipe || "Bahan baku"} · ${item.satuan || "Satuan belum diisi"}`, (item) => `${item.statusAdmin || "Pending"} ${item.statusSuperAdmin || "Pending"}`);
  add(state.barangOperasional, "Barang operasional", "./barang.html?jenis=operasional", "fa-toolbox", (item) => item.nama || item.name || `Barang ${item.id}`, (item) => `${item.tipe || "Operasional"} · ${item.satuan || "Satuan belum diisi"}`, (item) => item.statusAdmin || "");
  add(state.inventoryItems, "Stok barang", "./stok.html", "fa-boxes-packing", (item) => item.nama || item.name || `Stok ${item.id}`, (item) => `Saldo ${Number(item.datang || 0).toLocaleString("id-ID")} ${item.satuan || ""}`, (item) => `minimum ${Number(item.minimumStock || 0).toLocaleString("id-ID")}`);
  add(state.suppliers, "Supplier", "./supplier.html", "fa-truck-field", (item) => item.nama || item.name || `Supplier ${item.id}`, (item) => item.telepon || item.phone || item.alamat || "Data supplier", (item) => item.email || "");
  add(state.menus, "Menu & PO", "./menu.html", "fa-utensils", (item) => item.namaMenu || item.nama || `Menu ${item.id}`, (item) => item.tanggal ? formatDateID(String(item.tanggal).slice(0, 10)) : "Tanggal belum diisi", (item) => item.namaMenu || "");
  add(state.purchaseOrders, "Purchase order", "./menu.html", "fa-file-invoice", (item) => item.nomor || item.number || `PO ${item.id}`, (item) => getDashboardEntityLabel(item.supplierName || item.supplier || item.status, "Purchase order"), (item) => getDashboardEntityLabel(item.menuName, ""));
  add(state.sppLetters, "Dokumen & LPJ", "./surat.html", "fa-file-signature", (item) => item.number || item.nomor || item.perihal || `Surat ${item.id}`, (item) => item.supplierName || item.type || "Surat tersimpan", (item) => item.date || "");
  add(state.dokumen, "Dokumen Drive", "./dokumen.html", "fa-file-lines", (item) => item.name || `Dokumen ${item.id}`, (item) => item.mimeType || item.category || "Google Drive", (item) => item.modifiedTime || "");
  return records;
}

function renderGlobalSearchResults() {
  const input = document.getElementById("globalSearchInput");
  const results = document.getElementById("globalSearchResults");
  if (!input || !results) return;
  const term = input.value.trim().toLocaleLowerCase("id-ID");
  if (!term) {
    results.innerHTML = '<div class="px-3 py-5 text-center text-xs text-slate-500">Cari nama PM, bahan, supplier, menu, PO, atau dokumen.</div>';
    return;
  }
  const matches = getGlobalSearchRecords().map((item) => {
    const searchable = `${item.title} ${item.detail} ${item.extra} ${item.kind}`.toLocaleLowerCase("id-ID");
    return { ...item, searchable, score: item.title.toLocaleLowerCase("id-ID").startsWith(term) ? 0 : item.title.toLocaleLowerCase("id-ID").includes(term) ? 1 : 2 };
  }).filter((item) => item.searchable.includes(term)).sort((a, b) => a.score - b.score || a.title.localeCompare(b.title, "id-ID")).slice(0, 30);
  results.innerHTML = matches.length ? matches.map((item) => `<a href="${item.href}" class="flex items-center gap-3 rounded-xl px-3 py-3 transition hover:bg-sky-50 focus:bg-sky-50 focus:outline-none"><span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600"><i class="fa-solid ${item.icon}"></i></span><span class="min-w-0 flex-1"><strong class="block truncate text-xs text-slate-800">${escapeHtml(item.title)}</strong><span class="mt-1 block truncate text-[10px] text-slate-500">${escapeHtml(item.kind)}${item.detail ? ` · ${escapeHtml(item.detail)}` : ""}</span></span><i class="fa-solid fa-arrow-up-right-from-square text-[10px] text-slate-400"></i></a>`).join("") : '<div class="px-3 py-8 text-center text-xs text-slate-500"><i class="fa-solid fa-magnifying-glass mb-2 block text-lg text-slate-300"></i>Tidak ada data yang cocok.</div>';
}

window.openGlobalSearch = function () {
  const modal = document.getElementById("globalSearchModal");
  const input = document.getElementById("globalSearchInput");
  if (!modal || !input) return;
  modal.classList.remove("hidden");
  modal.classList.add("flex");
  input.value = "";
  renderGlobalSearchResults();
  window.setTimeout(() => input.focus(), 40);
};

window.closeGlobalSearch = function () {
  const modal = document.getElementById("globalSearchModal");
  modal?.classList.add("hidden");
  modal?.classList.remove("flex");
};

function setupGlobalSearch() {
  const modal = document.getElementById("globalSearchModal");
  const input = document.getElementById("globalSearchInput");
  if (!modal || !input || modal.dataset.ready === "true") return;
  modal.dataset.ready = "true";
  input.addEventListener("input", renderGlobalSearchResults);
  modal.addEventListener("click", (event) => { if (event.target === modal) window.closeGlobalSearch(); });
  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") { event.preventDefault(); window.openGlobalSearch(); }
    if (event.key === "Escape" && !modal.classList.contains("hidden")) window.closeGlobalSearch();
  });
}

function updateDashboardMetrics() {
  renderDashboardOperationsPanels();
  makeDashboardMetricCardsNavigable();
  updateDashboardProcurementSummary();
  const totalBarangElement = document.getElementById("statTotalBarang");
  if (!totalBarangElement) return;

  const isDashboardLoaded =
    window.appState.barangLoaded &&
    window.appState.suppliersLoaded &&
    window.appState.pmsLoaded;
  if (!isDashboardLoaded) {
    [
      "statTotalBarang",
      "statTotalSupplier",
      "statTotalPM",
      "statInsentifMitra",
      "statTotalDokumen",
    ].forEach((id) => {
      const element = document.getElementById(id);
      if (element)
        element.innerHTML =
          '<i class="fa-solid fa-spinner fa-spin text-base text-sky-500" aria-label="Memuat"></i>';
    });
    const chartLoading = document.getElementById("dashboardLoadingState");
    chartLoading?.classList.remove("hidden");
    return;
  }
  document.getElementById("dashboardPaguLoading")?.classList.add("hidden");

  const today = getLocalDateString();
  document.getElementById("statTotalBarang").innerText =
    window.appState.barang.filter((item) => String(item.tanggal || "").slice(0, 10) === today).length;
  document.getElementById("statTotalSupplier").innerText =
    window.appState.suppliers.length;
  const activePMs = window.appState.pms
    .filter((pm) => (pm.status || "Aktif") === "Aktif");
  const totalPenerimaManfaat = activePMs
    .reduce((total, pm) => total + getPMTotal(pm), 0);
  const totalPorsiSampel = activePMs
    .reduce((total, pm) => total + getPorsiSampelPM(pm), 0);
  document.getElementById("statTotalPM").innerText =
    (totalPenerimaManfaat + totalPorsiSampel).toLocaleString("id-ID");
  document.getElementById("statInsentifMitra").innerText =
    `Insentif Mitra: Rp ${((totalPenerimaManfaat + totalPorsiSampel) * 2000).toLocaleString("id-ID")}`;
  document.getElementById("statTotalDokumen").innerText =
    window.appState.dokumen.length;

  renderCharts();
  renderPaguDashboard();
}

function updateDashboardAttendancePeriod() {
  const element = document.getElementById("dashboardAttendancePeriod");
  if (!element) return;
  const start = String(window.appState.attendanceConfig?.periodStart || "");
  const end = String(window.appState.attendanceConfig?.periodEnd || "");
  element.textContent = start && end
    ? `${formatDateID(start)} – ${formatDateID(end)}`
    : "Belum diatur";
  updateDashboardProcurementSummary();
  document.querySelector('#view-dashboard button[onclick="openDashboardPeriodModal()"]')?.classList.toggle("hidden", !isAdminRole());
}

function updateDashboardProcurementSummary() {
  window.renderDashboardUsageHistory?.();
  const periodElement = document.getElementById("dashboardProcurementPeriod");
  if (!periodElement) return;
  const config = window.appState.attendanceConfig || {};
  const start = String(config.periodStart || "");
  const end = String(config.periodEnd || "");
  const effectiveStart = start && end ? start : getLocalDateString();
  const effectiveEnd = start && end ? end : effectiveStart;
  periodElement.textContent = start && end
    ? `${formatDateID(start)} – ${formatDateID(end)}`
    : `Hari ini · ${formatDateID(effectiveStart)}`;

  const loading = document.getElementById("dashboardLoadingState");
  const rawLoaded = Boolean(window.appState.barangLoaded);
  const operationalLoaded = Boolean(window.appState.barangOperasionalLoaded);
  loading?.classList.toggle("hidden", rawLoaded && operationalLoaded);
  if (!rawLoaded) return;

  const dateInPeriod = (value) => {
    const date = String(value || "").slice(0, 10);
    return date >= effectiveStart && date <= effectiveEnd;
  };
  const totals = (items) => items.reduce((sum, item) => {
    const price = Number(item?.harga || 0);
    const arrivals = Array.isArray(item?.arrivalHistory) ? item.arrivalHistory : [];
    const purchaseQuantity = arrivals.length
      ? arrivals.reduce((quantity, arrival) => {
          const arrivalDate = arrival.receivedDate || arrival.receivedAt || arrival.recordedAt;
          return quantity + (dateInPeriod(arrivalDate) ? Number(arrival.quantity || 0) : 0);
        }, 0)
      : (dateInPeriod(item?.tanggal) ? Number(item?.datang || 0) : 0);
    return {
      purchase: sum.purchase + purchaseQuantity * price,
      budget: sum.budget + (dateInPeriod(item?.tanggal) ? Number(item?.kebutuhan || 0) * price : 0),
    };
  }, { purchase: 0, budget: 0 });
  const raw = totals(window.appState.barang || []);
  const operational = totals(window.appState.barangOperasional || []);
  const pmBudget = (window.appState.pmDailyHistory || []).reduce((sum, record) => {
    const date = String(record.date || record.id || "").slice(0, 10);
    return date >= effectiveStart && date <= effectiveEnd
      ? sum + Number(record.totalPagu || 0)
      : sum;
  }, 0);
  const pmOperationalBudget = (window.appState.pmDailyHistory || []).reduce((sum, record) => {
    const date = String(record.date || record.id || "").slice(0, 10);
    if (date < effectiveStart || date > effectiveEnd) return sum;
    const sampleCount = Number(record.totalSampel ?? (record.pmDetails || []).reduce(
      (sampleSum, item) => sampleSum + Number(item.jumlahSampel || 0), 0,
    ));
    const recipientCount = Number(record.totalPenerima || 0) + sampleCount;
    return sum + Number(record.totalPaguOperasional ?? recipientCount * 3000);
  }, 0);
  const kitchenSettings = window.appState.kitchenSettings || {};
  const wageDefaults = { Security: [2, 150000], Aslap: [1, 200000], Chef: [1, 200000], Volunteer: [24, 100000] };
  const dailyWageTotal = Object.entries(wageDefaults).reduce((sum, [role, [defaultCount, defaultRate]]) => {
    const count = Math.max(0, Number(kitchenSettings[`daily${role}Count`] ?? defaultCount) || 0);
    const rate = Math.max(0, Number(kitchenSettings[`daily${role}Rate`] ?? defaultRate) || 0);
    return sum + count * rate;
  }, 0);
  const activeOperationalDates = new Set((window.appState.pmDailyHistory || []).map((record) => {
    const date = String(record.date || record.id || "").slice(0, 10);
    return dateInPeriod(date) ? date : "";
  }).filter(Boolean));
  const operationalWages = dailyWageTotal * activeOperationalDates.size;
  const schoolPicIncentives = getPMSchoolIncentiveSummary().total;
  const b3KaderIncentives = getB3KaderIncentiveSummary().total;
  const operationalIncentiveCosts = schoolPicIncentives + b3KaderIncentives;
  const operationalOutflow = operational.purchase + operationalWages + operationalIncentiveCosts;
  const rupiah = (value) => `Rp ${Math.round(value).toLocaleString("id-ID")}`;
  const operationalCostsNote = document.getElementById("dashboardOperationalCostsNote");
  if (operationalCostsNote) operationalCostsNote.textContent = `Gaji ${rupiah(operationalWages)} + insentif PIC sekolah ${rupiah(schoolPicIncentives)} + kader B3 ${rupiah(b3KaderIncentives)}.`;
  const values = {
    dashboardPurchaseRaw: raw.purchase,
    dashboardBudgetRaw: pmBudget,
    dashboardPurchaseOperational: operationalOutflow,
    dashboardBudgetOperational: pmOperationalBudget,
    dashboardRemainingRaw: pmBudget - raw.purchase,
    dashboardRemainingOperational: pmOperationalBudget - operationalOutflow,
  };
  Object.entries(values).forEach(([id, value]) => {
    const element = document.getElementById(id);
    if (element) element.textContent = rupiah(value);
  });
}

window.renderDashboardUsageHistory = function () {
  const body = document.getElementById("dashboardUsageHistoryRows");
  if (!body) return;
  const range = document.getElementById("dashboardUsageRange");
  const dateInput = document.getElementById("dashboardUsageDate");
  const monthInput = document.getElementById("dashboardUsageMonth");
  const selectedRange = range?.value || "day";
  const today = getLocalDateString();
  if (dateInput && !dateInput.value) dateInput.value = today;
  if (monthInput && !monthInput.value) monthInput.value = today.slice(0, 7);
  dateInput?.classList.toggle("hidden", selectedRange !== "day");
  monthInput?.classList.toggle("hidden", selectedRange !== "month");

  const allRecords = [...(window.appState.pmDailyHistory || [])]
    .map((record) => ({ ...record, historyDate: String(record.date || record.id || "").slice(0, 10) }))
    .filter((record) => /^\d{4}-\d{2}-\d{2}$/.test(record.historyDate));
  let records = allRecords;
  let rangeLabel = "Semua tanggal";
  if (selectedRange === "day") {
    const selectedDate = dateInput?.value || today;
    records = allRecords.filter((record) => record.historyDate === selectedDate);
    rangeLabel = formatDateID(selectedDate);
  } else if (selectedRange === "period") {
    const start = String(window.appState.attendanceConfig?.periodStart || "");
    const end = String(window.appState.attendanceConfig?.periodEnd || "");
    if (start && end) {
      records = allRecords.filter((record) => record.historyDate >= start && record.historyDate <= end);
      rangeLabel = `${formatDateID(start)} – ${formatDateID(end)}`;
    } else {
      records = [];
      rangeLabel = "Periode aktif belum diatur";
    }
  } else {
    const month = monthInput?.value || today.slice(0, 7);
    records = allRecords.filter((record) => record.historyDate.startsWith(month));
    const [year, monthNumber] = month.split("-").map(Number);
    rangeLabel = month ? new Date(year, monthNumber - 1, 1).toLocaleDateString("id-ID", { month: "long", year: "numeric" }) : "Pilih bulan";
  }

  const selectedDates = new Set(records.map((record) => record.historyDate));
  const purchaseForDate = (items, date) => (items || []).reduce((total, item) => {
    const price = Number(item?.harga || 0);
    const arrivals = Array.isArray(item?.arrivalHistory) ? item.arrivalHistory : [];
    if (arrivals.length) {
      return total + arrivals.reduce((subtotal, arrival) => {
        const rawDate = arrival.receivedDate || arrival.receivedAt || arrival.recordedAt || "";
        const arrivalDate = String(rawDate).slice(0, 10);
        return subtotal + (arrivalDate === date ? Number(arrival.quantity || 0) * price : 0);
      }, 0);
    }
    return total + (String(item?.tanggal || "").slice(0, 10) === date ? Number(item?.datang || 0) * price : 0);
  }, 0);
  const dailyWageTotal = (() => {
    const settings = window.appState.kitchenSettings || {};
    const defaults = { Security: [2, 150000], Aslap: [1, 200000], Chef: [1, 200000], Volunteer: [24, 100000] };
    return Object.entries(defaults).reduce((total, [role, [count, rate]]) => {
      const people = Math.max(0, Number(settings[`daily${role}Count`] ?? count) || 0);
      const dailyRate = Math.max(0, Number(settings[`daily${role}Rate`] ?? rate) || 0);
      return total + people * dailyRate;
    }, 0);
  })();
  const recordsByDate = new Map(records.map((record) => [record.historyDate, record]));
  const purchaseDates = (items) => {
    const dates = [];
    (items || []).forEach((item) => {
      const arrivals = Array.isArray(item?.arrivalHistory) ? item.arrivalHistory : [];
      if (arrivals.length) {
        arrivals.forEach((arrival) => {
          const date = String(arrival.receivedDate || arrival.receivedAt || arrival.recordedAt || "").slice(0, 10);
          if (/^\d{4}-\d{2}-\d{2}$/.test(date)) dates.push(date);
        });
      } else {
        const date = String(item?.tanggal || "").slice(0, 10);
        if (Number(item?.datang || 0) > 0 && /^\d{4}-\d{2}-\d{2}$/.test(date)) dates.push(date);
      }
    });
    return dates;
  };
  const allDates = new Set([...selectedDates, ...purchaseDates(window.appState.barang), ...purchaseDates(window.appState.barangOperasional)]);
  let dates = [...allDates];
  if (selectedRange === "day") {
    const selectedDate = dateInput?.value || today;
    dates = dates.filter((date) => date === selectedDate);
  } else if (selectedRange === "period") {
    const start = String(window.appState.attendanceConfig?.periodStart || "");
    const end = String(window.appState.attendanceConfig?.periodEnd || "");
    dates = start && end ? dates.filter((date) => date >= start && date <= end) : [];
  } else {
    const month = monthInput?.value || today.slice(0, 7);
    dates = dates.filter((date) => date.startsWith(month));
  }
  dates.sort((a, b) => b.localeCompare(a));
  const sum = { raw: 0, operational: 0, facilityIncentive: 0, school: 0, b3: 0, pm: 0 };
  const mapped = dates.map((date) => {
    const record = recordsByDate.get(date) || null;
    const details = Array.isArray(record?.pmDetails) ? record.pmDetails : [];
    let school = 0;
    let b3 = 0;
    if (details.length) {
      details.forEach((item) => {
        const recipients = Number(item.totalPenerima || 0);
        if (String(item.jenis || "").toUpperCase() === "B3") b3 += recipients;
        else school += recipients;
      });
    } else {
      school = Number(record?.totalPenerima || 0);
    }
    const pm = school + b3;
    const rawPurchase = purchaseForDate(window.appState.barang, date);
    const operationalPurchase = purchaseForDate(window.appState.barangOperasional, date);
    const hasPMRecap = Boolean(record);
    const wages = hasPMRecap ? dailyWageTotal : 0;
    const facilityIncentive = hasPMRecap
      ? Number(record.totalInsentifMitra ?? (details.length
        ? details.reduce((incentiveSum, item) => incentiveSum + Number(item.insentifMitra || 0), 0)
        : (pm + Number(record.totalSampel || 0)) * 2000))
      : 0;
    const incentives = details.reduce((incentiveSum, item) => incentiveSum + (
      String(item.jenis || "").toUpperCase() === "B3"
        ? (Number.isFinite(Number(item.insentifKaderB3)) ? Number(item.insentifKaderB3) : getB3KaderIncentiveRate(item.totalPenerima))
        : getPicIncentiveRate(item.totalPorsiInsentif ?? (Number(item.totalPenerima || 0) + Number(item.jumlahSampel || 0)))
    ), 0);
    const values = { raw: rawPurchase, operational: operationalPurchase + wages + incentives, facilityIncentive, school, b3, pm };
    Object.keys(sum).forEach((key) => { sum[key] += values[key]; });
    return { date, ...values };
  });
  const rupiah = (value) => formatRupiah(value);
  const number = (value) => Number(value || 0).toLocaleString("id-ID");
  const setText = (id, value) => { const element = document.getElementById(id); if (element) element.textContent = value; };
  setText("dashboardUsageRangeLabel", `${rangeLabel} · ${mapped.length.toLocaleString("id-ID")} hari tercatat`);
  setText("dashboardUsageRawTotal", rupiah(sum.raw));
  setText("dashboardUsageOperationalTotal", rupiah(sum.operational));
  setText("dashboardUsageFacilityIncentiveTotal", rupiah(sum.facilityIncentive));
  setText("dashboardUsageSchoolTotal", number(sum.school));
  setText("dashboardUsageB3Total", number(sum.b3));
  setText("dashboardUsagePMTotal", number(sum.pm));
  if (!window.appState.pmDailyHistoryLoaded) {
    body.innerHTML = '<tr><td colspan="7" class="px-3 py-6 text-center text-slate-400"><i class="fa-solid fa-spinner fa-spin mr-2"></i>Memuat riwayat...</td></tr>';
    return;
  }
  if (window.appState.pmDailyHistoryError) {
    body.innerHTML = `<tr><td colspan="7" class="px-3 py-6 text-center text-rose-600">${escapeHtml(window.appState.pmDailyHistoryError)}</td></tr>`;
    return;
  }
  if (!mapped.length) {
    body.innerHTML = '<tr><td colspan="7" class="px-3 py-6 text-center text-slate-400">Belum ada pembelian atau rekap PM pada rentang ini.</td></tr>';
    return;
  }
  body.innerHTML = mapped.map((item) => `<tr><td class="whitespace-nowrap px-3 py-3 font-semibold text-slate-700">${escapeHtml(formatDateID(item.date))}</td><td class="whitespace-nowrap px-3 py-3 text-right font-semibold text-amber-700">${rupiah(item.raw)}</td><td class="whitespace-nowrap px-3 py-3 text-right font-semibold text-orange-700">${rupiah(item.operational)}</td><td class="whitespace-nowrap px-3 py-3 text-right font-semibold text-teal-700">${rupiah(item.facilityIncentive)}</td><td class="px-3 py-3 text-right">${number(item.school)}</td><td class="px-3 py-3 text-right">${number(item.b3)}</td><td class="px-3 py-3 text-right font-bold text-emerald-700">${number(item.pm)}</td></tr>`).join("");
};

window.openDashboardPeriodModal = function () {
  if (!isAdminRole()) return showToast("Anda tidak memiliki akses mengatur periode aplikasi", "error");
  const config = window.appState.attendanceConfig || {};
  const today = getLocalDateString();
  const validSavedRange = config.periodStart >= today && config.periodEnd >= today && config.periodEnd >= config.periodStart;
  window.dashboardPeriodPickerState = {
    today,
    start: validSavedRange ? String(config.periodStart) : "",
    end: validSavedRange ? String(config.periodEnd) : "",
    month: new Date(`${validSavedRange ? config.periodStart : today}T12:00:00`),
  };
  document.getElementById("absensiPeriodStart").value = window.dashboardPeriodPickerState.start;
  document.getElementById("absensiPeriodEnd").value = window.dashboardPeriodPickerState.end;
  const resetButton = document.getElementById("dashboardPeriodResetBtn");
  if (resetButton) resetButton.disabled = !(config.periodStart && config.periodEnd);
  document.getElementById("dashboardPeriodModalError")?.classList.add("hidden");
  renderDashboardPeriodCalendar();
  renderDashboardPeriodHistory();
  const modal = document.getElementById("dashboardPeriodModal");
  modal?.classList.remove("hidden");
  modal?.classList.add("flex");
};

window.changeDashboardPeriodMonth = function (offset) {
  const state = window.dashboardPeriodPickerState;
  if (!state) return;
  state.month = new Date(state.month.getFullYear(), state.month.getMonth() + Number(offset), 1, 12);
  renderDashboardPeriodCalendar();
};

window.selectDashboardPeriodDate = function (date) {
  const state = window.dashboardPeriodPickerState;
  if (!state || date < state.today) return;
  if (!state.start || state.end) {
    state.start = date;
    state.end = "";
  } else if (date < state.start) {
    state.start = date;
  } else {
    const selectedLength = Math.round((new Date(`${date}T12:00:00`) - new Date(`${state.start}T12:00:00`)) / 86400000) + 1;
    if (selectedLength > 14) {
      const error = document.getElementById("dashboardPeriodModalError");
      if (error) { error.textContent = "Satu periode maksimal 14 hari."; error.classList.remove("hidden"); }
      return;
    }
    state.end = date;
  }
  document.getElementById("dashboardPeriodModalError")?.classList.add("hidden");
  document.getElementById("absensiPeriodStart").value = state.start;
  document.getElementById("absensiPeriodEnd").value = state.end;
  renderDashboardPeriodCalendar();
};

function renderDashboardPeriodCalendar() {
  const state = window.dashboardPeriodPickerState;
  const grid = document.getElementById("dashboardPeriodCalendarGrid");
  const monthLabel = document.getElementById("dashboardPeriodMonthLabel");
  const selection = document.getElementById("dashboardPeriodSelection");
  const saveButton = document.getElementById("absensiPeriodSaveBtn");
  if (!state || !grid || !monthLabel || !selection) return;
  const year = state.month.getFullYear();
  const month = state.month.getMonth();
  monthLabel.textContent = new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric" }).format(state.month);
  const firstDay = new Date(year, month, 1, 12);
  const mondayOffset = (firstDay.getDay() + 6) % 7;
  const cells = Array.from({ length: 42 }, (_, index) => {
    const date = new Date(year, month, index - mondayOffset + 1, 12);
    const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    const inMonth = date.getMonth() === month;
    const maximumEnd = state.start && !state.end
      ? (() => { const max = new Date(`${state.start}T12:00:00`); max.setDate(max.getDate() + 13); return `${max.getFullYear()}-${String(max.getMonth() + 1).padStart(2, "0")}-${String(max.getDate()).padStart(2, "0")}`; })()
      : "";
    const disabled = !inMonth || iso < state.today || Boolean(maximumEnd && iso > maximumEnd);
    const isStart = iso === state.start;
    const isEnd = iso === state.end;
    const inRange = Boolean(state.start && state.end && iso > state.start && iso < state.end);
    const selected = isStart || isEnd;
    const classes = selected
      ? "bg-violet-700 text-white shadow-md shadow-violet-200"
      : inRange
        ? "bg-violet-100 text-violet-800"
        : disabled
          ? "cursor-not-allowed text-slate-300"
          : "text-slate-700 hover:bg-violet-100 hover:text-violet-800";
    return `<button type="button" ${disabled ? "disabled" : `onclick="selectDashboardPeriodDate('${iso}')"`} class="h-9 rounded-xl text-xs font-semibold transition ${classes}">${date.getDate()}</button>`;
  });
  grid.innerHTML = cells.join("");
  selection.textContent = state.start
    ? state.end
      ? `${formatDateID(state.start)} – ${formatDateID(state.end)}`
      : `${formatDateID(state.start)} – pilih tanggal akhir`
    : "Pilih tanggal mulai, lalu tanggal akhir";
  if (saveButton) saveButton.disabled = !(state.start && state.end);
}

function renderDashboardPeriodHistory() {
  const container = document.getElementById("dashboardPeriodHistory");
  const count = document.getElementById("dashboardPeriodHistoryCount");
  if (!container) return;
  const history = Array.isArray(window.appState.attendanceConfig?.periodHistory)
    ? [...window.appState.attendanceConfig.periodHistory].reverse()
    : [];
  if (count) {
    count.textContent = history.length > 99 ? "99+" : String(history.length);
    count.classList.toggle("hidden", history.length === 0);
  }
  container.innerHTML = history.length
    ? history.map((item) => `<article class="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2"><div><p class="text-[10px] font-semibold text-slate-700">${escapeHtml(formatDateID(item.start || ""))} – ${escapeHtml(formatDateID(item.end || ""))}</p><p class="mt-0.5 text-[9px] text-slate-400">${item.action === "reset" ? "Direset" : "Diganti"}${item.changedAt ? ` · ${escapeHtml(formatDateID(String(item.changedAt).slice(0, 10)))}` : ""}</p></div><i class="fa-regular fa-clock text-slate-400"></i></article>`).join("")
    : '<p class="text-[10px] text-slate-400">Belum ada riwayat periode.</p>';
}

window.openDashboardPeriodHistoryModal = function () {
  renderDashboardPeriodHistory();
  const modal = document.getElementById("dashboardPeriodHistoryModal");
  modal?.classList.remove("hidden");
  modal?.classList.add("flex");
};

window.closeDashboardPeriodHistoryModal = function () {
  const modal = document.getElementById("dashboardPeriodHistoryModal");
  modal?.classList.add("hidden");
  modal?.classList.remove("flex");
};

window.closeDashboardPeriodModal = function () {
  const modal = document.getElementById("dashboardPeriodModal");
  modal?.classList.add("hidden");
  modal?.classList.remove("flex");
};

window.renderPaguDashboard = function () {
  const canvas = document.getElementById("dashboardPaguChart");
  const summary = document.getElementById("dashboardPaguSummary");
  if (!canvas || !summary) return;
  if (!window.appState.pmsLoaded) {
    document.getElementById("dashboardPaguLoading")?.classList.remove("hidden");
    return;
  }
  document.getElementById("dashboardPaguLoading")?.classList.add("hidden");
  const yearSelect = document.getElementById("dashboardPaguYear");
  const availableYears = [
    ...new Set(
      window.appState.pms
        .filter((pm) => (pm.status || "Aktif") === "Aktif")
        .map((pm) =>
          String(pm.tanggal || pm.createdAt || new Date().toISOString()).slice(
            0,
            4,
          ),
        )
        .filter((year) => /^\d{4}$/.test(year)),
    ),
  ].sort();
  const currentYear = String(new Date().getFullYear());
  if (yearSelect) {
    const selectedYear = yearSelect.value || currentYear;
    const years = [...new Set([...availableYears, currentYear])].sort();
    yearSelect.innerHTML = years
      .map((year) => `<option value="${year}">${year}</option>`)
      .join("");
    yearSelect.value = years.includes(selectedYear)
      ? selectedYear
      : currentYear;
  }
  const selectedYear = yearSelect?.value || currentYear;
  const monthly = Array.from({ length: 12 }, () => ({ big: 0, small: 0 }));
  window.appState.pms
    .filter((pm) => (pm.status || "Aktif") === "Aktif")
    .forEach((pm) => {
      const rawDate = String(pm.tanggal || pm.createdAt || "");
      if (rawDate.slice(0, 4) !== selectedYear) return;
      const month = Number(rawDate.slice(5, 7)) - 1;
      if (month < 0 || month > 11) return;
      if (pm.jenis === "SD") {
        monthly[month].big += getPorsiBesarPM(pm);
        monthly[month].small += Number(pm.kelas13 || 0);
      } else if (pm.jenis === "B3") {
        monthly[month].big += getPorsiBesarPM(pm);
        monthly[month].small += Number(pm.balita || 0);
      } else if (["SMP", "SMA"].includes(pm.jenis)) {
        monthly[month].big += getPorsiBesarPM(pm);
      } else if (pm.jenis === "TK") {
        monthly[month].big += getPorsiBesarPM(pm);
        monthly[month].small += Number(pm.target || 0);
      }
    });
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "Mei",
    "Jun",
    "Jul",
    "Agu",
    "Sep",
    "Okt",
    "Nov",
    "Des",
  ];
  const totalBig = monthly.reduce((sum, row) => sum + row.big, 0);
  const totalSmall = monthly.reduce((sum, row) => sum + row.small, 0);
  const totalPagu = totalBig * 10000 + totalSmall * 8000;
  summary.innerHTML = `<div class="rounded-xl bg-emerald-50 p-4"><p class="text-[10px] font-bold uppercase text-emerald-700">Porsi Besar</p><p class="mt-1 text-xl font-extrabold text-emerald-800">${totalBig.toLocaleString("id-ID")}</p></div><div class="rounded-xl bg-sky-50 p-4"><p class="text-[10px] font-bold uppercase text-sky-700">Porsi Kecil</p><p class="mt-1 text-xl font-extrabold text-sky-800">${totalSmall.toLocaleString("id-ID")}</p></div><div class="rounded-xl bg-amber-50 p-4"><p class="text-[10px] font-bold uppercase text-amber-700">Total Pagu</p><p class="mt-1 text-lg font-extrabold text-amber-800">Rp ${totalPagu.toLocaleString("id-ID")}</p><p class="mt-1 text-[10px] text-amber-700">Besar Rp10.000  -  Kecil Rp8.000</p></div>`;
  if (typeof Chart === "undefined") return;
  if (window.appState.dashboardPaguChart)
    window.appState.dashboardPaguChart.destroy();
  window.appState.dashboardPaguChart = new Chart(canvas.getContext("2d"), {
    type: "bar",
    data: {
      labels: months,
      datasets: [
        {
          label: "Porsi besar",
          data: monthly.map((row) => row.big),
          backgroundColor: "#10b981",
          borderRadius: 5,
          yAxisID: "y",
        },
        {
          label: "Porsi kecil",
          data: monthly.map((row) => row.small),
          backgroundColor: "#38bdf8",
          borderRadius: 5,
          yAxisID: "y",
        },
        {
          label: "Pagu (juta rupiah)",
          data: monthly.map(
            (row) => (row.big * 10000 + row.small * 8000) / 1000000,
          ),
          type: "line",
          borderColor: "#f59e0b",
          backgroundColor: "#f59e0b",
          tension: 0.3,
          yAxisID: "y1",
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      scales: {
        y: {
          beginAtZero: true,
          title: { display: true, text: "Jumlah porsi" },
        },
        y1: {
          beginAtZero: true,
          position: "right",
          grid: { drawOnChartArea: false },
          title: { display: true, text: "Pagu (juta Rp)" },
        },
      },
      plugins: {
        legend: { position: "bottom" },
        tooltip: {
          callbacks: {
            label: (context) =>
              context.datasetIndex === 2
                ? `${context.dataset.label}: Rp ${(Number(context.raw) * 1000000).toLocaleString("id-ID")}`
                : `${context.dataset.label}: ${Number(context.raw).toLocaleString("id-ID")}`,
          },
        },
      },
    },
  });
};

function renderCharts() {
  const ctx1 = document.getElementById("dashboardChart")?.getContext("2d");
  if (ctx1) {
    if (window.appState.dashboardChart)
      window.appState.dashboardChart.destroy();

    const labels = window.appState.barang.map((b) =>
      (b.nama || b.name || "").substring(0, 10),
    );
    const kebutuhanData = window.appState.barang.map((b) => b.kebutuhan || 0);
    const datangData = window.appState.barang.map(getItemReceivedQuantity);

    window.appState.dashboardChart = new Chart(ctx1, {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            label: "Target Kebutuhan",
            data: kebutuhanData,
            backgroundColor: "#38bdf8",
            borderRadius: 6,
          },
          {
            label: "Realisasi Datang",
            data: datangData,
            backgroundColor: "#10b981",
            borderRadius: 6,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: "bottom" } },
      },
    });
  }

}

window.switchView = function (viewName) {
  document
    .querySelectorAll("main > section")
    .forEach((sec) => sec.classList.add("hidden"));
  const targetSec = document.getElementById(`view-${viewName}`);
  if (targetSec) targetSec.classList.remove("hidden");

  document.querySelectorAll(".nav-item").forEach((nav) => {
    nav.classList.remove(
      "bg-sky-600",
      "text-white",
      "shadow-md",
      "shadow-sky-600/30",
    );
    nav.classList.add("hover:bg-slate-800", "hover:text-white");
  });
  const activeNav = document.getElementById(`nav-${viewName}`);
  if (activeNav) {
    activeNav.classList.add(
      "bg-sky-600",
      "text-white",
      "shadow-md",
      "shadow-sky-600/30",
    );
    activeNav.classList.remove("hover:bg-slate-800");
  }

  const titleMap = {
    dashboard: "Dashboard Program MBG",
    applications: "Aplikasi SPPG",
    barang: "Kelola Barang Logistik MBG",
    supplier: "Daftar Supplier Mitra",
    pm: "Penerima Manfaat (PM)",
    dokumen: "Dokumen Kelengkapan & LPJ",
  };
  document.getElementById("pageTitle").innerText =
    titleMap[viewName] || "MBG System";
  const subtitleMap = {
    dashboard: "Ringkasan operasional dan distribusi bahan gizi gratis",
    applications: "Pilih aplikasi untuk melanjutkan pekerjaan",
  };
  const subtitle = document.getElementById("pageSubTitle");
  if (subtitle && subtitleMap[viewName]) subtitle.textContent = subtitleMap[viewName];
  if (viewName === "pm") setTimeout(renderPMMap, 100);
  toggleSidebar(false);
};

window.copyApplicationLink = async function (path, button) {
  const link = new URL(String(path || ""), window.location.href).href;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(link);
    } else {
      const input = document.createElement("textarea");
      input.value = link;
      input.setAttribute("readonly", "");
      input.style.position = "fixed";
      input.style.opacity = "0";
      document.body.append(input);
      input.select();
      const copied = document.execCommand("copy");
      input.remove();
      if (!copied) throw new Error("Salin tautan gagal.");
    }
    const original = button?.innerHTML;
    if (button) {
      button.innerHTML = '<i class="fa-solid fa-check mr-1"></i>Tersalin';
      window.setTimeout(() => { button.innerHTML = original; }, 1600);
    }
    showToast("Link aplikasi berhasil disalin", "success");
  } catch (error) {
    showToast(error.message || "Link aplikasi gagal disalin", "error");
  }
};

window.toggleSidebar = function (show) {
  const sb = document.getElementById("sidebar");
  const ov = document.getElementById("sidebarOverlay");
  if (show) {
    sb.classList.remove("-translate-x-full");
    ov.classList.remove("hidden");
  } else {
    sb.classList.add("-translate-x-full");
    ov.classList.add("hidden");
  }
};

window.toggleAbsensiNavigation = function () {
  const submenu = document.getElementById("nav-absensi-submenu");
  const toggle = document.getElementById("nav-absensi-toggle");
  if (!submenu || !toggle) return;
  const expanded = submenu.classList.toggle("hidden") === false;
  toggle.setAttribute("aria-expanded", String(expanded));
  toggle.querySelector(".fa-chevron-down")?.classList.toggle("rotate-180", expanded);
};

window.setAbsensiHistoryDivisionFilter = function (divisionId = "") {
  window.appState.attendanceHistoryDivisionFilter = String(divisionId || "");
  window.renderAbsensiPage?.();
};

window.setAbsensiHistoryDateFilter = function (field, value = "") {
  if (field === "from") window.appState.attendanceHistoryFromDate = String(value || "");
  if (field === "to") window.appState.attendanceHistoryToDate = String(value || "");
  window.renderAbsensiPage?.();
};

window.printAbsensiHistoryReport = function () {
  if (!isAdminRole()) return showToast("Anda tidak memiliki akses mencetak laporan absensi", "error");
  if (!window.appState.attendanceReplacementsLoaded) return showToast("Data penggantian masih dimuat. Coba cetak sebentar lagi.", "info");
  if (window.appState.attendanceReplacementLoadError) return showToast("Data penggantian gagal dimuat. Laporan belum bisa mencantumkan gaji pengganti.", "error");
  const report = window.activeAbsensiHistoryReport;
  if (!report) return showToast("Data laporan belum siap", "error");
  const printWindow = window.open("", "_blank");
  if (!printWindow) return showToast("Izinkan pop-up browser untuk mencetak laporan", "error");
  const selectedDivision = (window.appState.attendanceDivisions || []).find((item) => String(item.id) === String(report.selectedDivisionId));
  const period = report.fromDate || report.toDate
    ? `${report.fromDate ? formatDateID(report.fromDate) : "Awal data"} – ${report.toDate ? formatDateID(report.toDate) : "Hari ini"}`
    : "Semua tanggal";
  const rows = report.dailyRecords.map((group) => {
    const pergi = group.records.find((record) => record.punchType === "pergi");
    const pulang = group.records.find((record) => record.punchType === "pulang");
    const status = [...new Set(group.records.map((record) => record.status).filter(Boolean))].join(" / ") || "-";
    const time = (record) => record ? escapeHtml(attendancePrintTime(record)) : "-";
    return `<tr><td>${escapeHtml(formatDateID(group.date))}</td><td>${escapeHtml(group.name)}</td><td>${time(pergi)}</td><td>${time(pulang)}</td><td>${escapeHtml(group.divisionName)}<small>${escapeHtml(group.workHours || pergi?.workHours || pulang?.workHours || "")}</small></td><td>${escapeHtml(status)}</td><td class="money">${escapeHtml(formatRupiah(group.salaryInfo?.amount || 0))}${group.salaryInfo?.replacement ? `<small>Tarif divisi ${escapeHtml(group.salaryInfo.replacement.requesterDivision || "pengganti")}</small>` : ""}</td></tr>`;
  }).join("");
  const reportSalaryTotal = report.salaryByDivision.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const salaryRows = report.salaryByDivision.map((item) => `<tr><td>${escapeHtml(item.name)}</td><td>${item.days} hari hadir</td><td class="money">${escapeHtml(formatRupiah(item.amount))}</td></tr>`).join("") + (report.salaryByDivision.length ? `<tr><th colspan="2">Total keseluruhan</th><th class="money">${escapeHtml(formatRupiah(reportSalaryTotal))}</th></tr>` : "");
  const volunteerSalaryRows = (report.salaryByVolunteer || []).map((item) => `<tr><td>${escapeHtml(item.name)}</td><td>${item.days} hari hadir</td><td class="money">${escapeHtml(formatRupiah(item.amount))}</td></tr>`).join("");
  const replacementRows = report.replacementDetails.map(({ request, targetAttended }) => `<tr><td>${escapeHtml(formatDateID(request.date || ""))}</td><td>${escapeHtml(request.requesterName || "-")}</td><td>${escapeHtml(request.targetName || "-")}</td><td>${escapeHtml(request.requesterDivision || "-")}</td><td>${targetAttended ? "Hadir" : "Belum ada absen pengganti"}</td><td class="money">${escapeHtml(formatRupiah(Number(request.dailySalary || 0)))}</td></tr>`).join("");
  const safePeriod = escapeHtml(period);
  printWindow.document.write(`<!doctype html><html lang="id"><head><meta charset="utf-8"><title>Laporan Absensi Relawan</title><style>body{font:12px Arial,sans-serif;color:#172033;margin:28px}h1{font-size:20px;margin:0 0 5px}h2{font-size:14px;margin:24px 0 8px}.meta{color:#526174;margin-bottom:18px}table{width:100%;border-collapse:collapse;margin-top:8px}th,td{border:1px solid #d7dee8;padding:7px;text-align:left;vertical-align:top}th{background:#f1f5f9;font-size:10px;text-transform:uppercase}.money{text-align:right;white-space:nowrap}small{display:block;margin-top:3px;color:#637083;font-size:10px}@media print{body{margin:12mm}h2{break-after:avoid}tr{break-inside:avoid}}</style></head><body><h1>Laporan Absensi Relawan</h1><div class="meta">Periode: ${safePeriod} · Divisi: ${escapeHtml(selectedDivision?.name || "Semua divisi")} · Dicetak: ${escapeHtml(new Date().toLocaleString("id-ID"))}</div><table><thead><tr><th>Tanggal</th><th>Relawan</th><th>Pergi</th><th>Pulang</th><th>Divisi & jam kerja</th><th>Status</th><th>Gaji</th></tr></thead><tbody>${rows || '<tr><td colspan="7">Tidak ada catatan absensi pada filter ini.</td></tr>'}</tbody></table><h2>Total gaji per relawan</h2><table><thead><tr><th>Relawan</th><th>Hari hadir</th><th>Total gaji termasuk penggantian</th></tr></thead><tbody>${volunteerSalaryRows || '<tr><td colspan="3">Belum ada gaji tercatat.</td></tr>'}</tbody></table><h2>Total gaji per divisi</h2><table><thead><tr><th>Divisi</th><th>Hari hadir</th><th>Total gaji</th></tr></thead><tbody>${salaryRows || '<tr><td colspan="3">Belum ada gaji tercatat.</td></tr>'}</tbody></table><h2>Penggantian diterima</h2><table><thead><tr><th>Tanggal</th><th>Relawan digantikan</th><th>Pengganti</th><th>Divisi tarif</th><th>Kehadiran pengganti</th><th>Gaji dialihkan</th></tr></thead><tbody>${replacementRows || '<tr><td colspan="6">Tidak ada penggantian diterima pada filter ini.</td></tr>'}</tbody></table><p class="meta">Gaji dihitung dari gaji harian × hari hadir. Pengganti yang hadir menggunakan tarif divisi yang digantikan.</p><script>window.onload=()=>window.print();</script></body></html>`);
  printWindow.document.close();
};

function attendancePrintTime(record) {
  if (record.time) return record.time;
  const date = record.createdAt?.toDate ? record.createdAt.toDate() : new Date(record.createdAt || "");
  return Number.isNaN(date.getTime()) ? "-" : new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit" }).format(date);
}

window.renderAbsensiPage = function () {
  const content = document.getElementById("absensiPageContent");
  if (!content) return;
  const tab = new URLSearchParams(location.search).get("tab") || "relawan";
  if (tab === "pengaturan") return;
  const volunteers = window.appState.attendanceVolunteers || [];
  const divisions = window.appState.attendanceDivisions || [];
  const records = [...(window.appState.attendanceRecords || [])].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  const attendanceTime = (record) => {
    if (record.time) return record.time;
    const date = record.createdAt?.toDate ? record.createdAt.toDate() : new Date(record.createdAt || "");
    return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit" }).format(date);
  };
  const canEdit = isAdminRole();
  ["absensiAddVolunteerBtn", "absensiAddDivisionBtn", "absensiAddRecordBtn"].forEach((id) => {
    const button = document.getElementById(id);
    if (button) button.disabled = !canEdit;
  });
  if (window.appState.attendanceError) {
    content.innerHTML = `<div class="rounded-xl bg-rose-50 p-4 text-sm text-rose-700">${escapeHtml(window.appState.attendanceError)}</div>`;
    return;
  }
  if (!window.appState.attendanceLoaded) {
    content.innerHTML = '<div class="flex min-h-40 items-center justify-center rounded-xl border border-slate-100 bg-white text-sm font-semibold text-sky-700"><i class="fa-solid fa-spinner fa-spin mr-3 text-lg"></i>Memuat data absensi...</div>';
    return;
  }
  if (window.activeAbsensiVolunteerDetailId) window.renderAbsensiVolunteerDetail?.();
  const empty = (message) => `<div class="rounded-2xl border border-dashed border-slate-200 px-4 py-10 text-center text-sm text-slate-500"><i class="fa-regular fa-folder-open mb-2 block text-xl text-slate-300"></i>${message}</div>`;
  if (tab === "divisi") {
    content.innerHTML = divisions.length ? `<div class="grid gap-3 md:grid-cols-2">${divisions.map((division) => {
      const safeId = encodeURIComponent(division.id);
      const count = volunteers.filter((person) => String(person.divisionId || "") === String(division.id)).length;
      const workHours = division.start && division.end ? `${division.start} - ${division.end}` : "Jam kerja belum diatur";
      return `<article class="rounded-2xl border border-slate-200 bg-white p-4"><div class="flex items-start justify-between gap-3"><div class="min-w-0"><h3 class="font-bold text-slate-800">${escapeHtml(division.name || "Divisi")}</h3><p class="mt-2 text-sm font-semibold text-sky-700"><i class="fa-regular fa-clock mr-1"></i>${escapeHtml(workHours)}</p><p class="mt-1 text-sm font-bold text-emerald-700">${escapeHtml(formatRupiah(Number(division.dailySalary || 0)))} <span class="text-[10px] font-medium text-slate-500">/ hari kerja</span></p><p class="mt-1 text-[11px] text-slate-500">${count} relawan</p></div>${canEdit ? `<div class="flex gap-1"><button type="button" onclick="openAbsensiDivisionModal(decodeURIComponent('${safeId}'))" class="rounded-lg p-2 text-sky-700 hover:bg-sky-50" title="Edit divisi"><i class="fa-solid fa-pen"></i></button><button type="button" onclick="deleteAbsensiDivision(decodeURIComponent('${safeId}'))" class="rounded-lg p-2 text-rose-600 hover:bg-rose-50" title="Hapus divisi"><i class="fa-solid fa-trash"></i></button></div>` : ""}</div></article>`;
    }).join("")}</div>` : empty("Belum ada divisi. Tambahkan divisi dan jam kerja.");
    return;
  }
  if (tab === "riwayat") {
    const selectedDivisionId = window.appState.attendanceHistoryDivisionFilter || "";
    const fromDate = window.appState.attendanceHistoryFromDate || "";
    const toDate = window.appState.attendanceHistoryToDate || "";
    const replacements = window.appState.attendanceReplacements || [];
    const acceptedReplacements = replacements.filter((request) => request.status === "diterima" && (!fromDate || String(request.date || "") >= fromDate) && (!toDate || String(request.date || "") <= toDate) && (!selectedDivisionId || String(request.requesterDivisionId || "") === selectedDivisionId));
    const grouped = new Map();
    records.forEach((record) => {
      const workDate = record.workDate || record.date || "";
      if (fromDate && workDate < fromDate) return;
      if (toDate && workDate > toDate) return;
      if (selectedDivisionId) {
        const selectedDivision = divisions.find((division) => String(division.id) === selectedDivisionId);
        const matchesDivision = String(record.divisionId || "") === selectedDivisionId
          || (!record.divisionId && selectedDivision && String(record.divisionName || "").trim().toLowerCase() === String(selectedDivision.name || "").trim().toLowerCase());
        const isAcceptedSubstitute = acceptedReplacements.some((request) => String(request.targetEmail || "").toLowerCase() === String(record.volunteerId || "").toLowerCase() && String(request.date || "") === workDate);
        if (!matchesDivision && !isAcceptedSubstitute) return;
      }
      const key = `${workDate}|${String(record.volunteerId || record.volunteerName || "").trim().toLowerCase()}`;
      if (!grouped.has(key)) grouped.set(key, { date: workDate, volunteerId: record.volunteerId || "", name: record.volunteerName || "-", divisionId: record.divisionId || "", divisionName: record.divisionName || "-", workHours: record.workHours || "", records: [] });
      grouped.get(key).records.push(record);
    });
    const dailyRecords = [...grouped.values()].sort((a, b) => String(b.date).localeCompare(String(a.date)) || a.name.localeCompare(b.name, "id"));
    const getGroupSalary = (group) => {
      const attended = group.records.some((record) => ["hadir", "terlambat"].includes(String(record.status || "").trim().toLowerCase()));
      if (!attended) return { amount: 0, divisionId: group.divisionId, divisionName: group.divisionName, replacement: null };
      const replacement = acceptedReplacements.find((request) => String(request.targetEmail || "").toLowerCase() === String(group.volunteerId || "").toLowerCase() && String(request.date || "") === group.date);
      const requesterHasTransferredDay = acceptedReplacements.some((request) => String(request.requesterEmail || "").toLowerCase() === String(group.volunteerId || "").toLowerCase() && String(request.date || "") === group.date);
      if (requesterHasTransferredDay) return { amount: 0, divisionId: group.divisionId, divisionName: group.divisionName, replacement: null };
      if (replacement) return { amount: Number(replacement.dailySalary || 0), divisionId: replacement.requesterDivisionId || "", divisionName: replacement.requesterDivision || "Divisi", replacement };
      const division = divisions.find((item) => String(item.id) === String(group.divisionId))
        || divisions.find((item) => String(item.name || "").trim().toLowerCase() === String(group.divisionName || "").trim().toLowerCase());
      return { amount: Number(division?.dailySalary || 0), divisionId: division?.id || group.divisionId, divisionName: division?.name || group.divisionName, replacement: null };
    };
    const salaryByDivision = new Map();
    const salaryByVolunteer = new Map();
    dailyRecords.forEach((group) => {
      const salary = getGroupSalary(group);
      if (salary.amount > 0) {
        const key = String(group.volunteerId || group.name).toLowerCase();
        const person = salaryByVolunteer.get(key) || { id: key, name: group.name || "Relawan", amount: 0, days: 0 };
        person.amount += salary.amount;
        person.days += 1;
        salaryByVolunteer.set(key, person);
      }
      if (!salary.divisionId) return;
      const previous = salaryByDivision.get(String(salary.divisionId)) || { id: String(salary.divisionId), name: salary.divisionName || "Divisi", amount: 0, days: 0 };
      previous.amount += salary.amount;
      previous.days += 1;
      salaryByDivision.set(String(salary.divisionId), previous);
    });
    const replacementDetails = acceptedReplacements.map((request) => {
      const targetGroup = dailyRecords.find((group) => String(group.volunteerId || "").toLowerCase() === String(request.targetEmail || "").toLowerCase() && group.date === request.date);
      const targetAttended = targetGroup?.records.some((record) => ["hadir", "terlambat"].includes(String(record.status || "").trim().toLowerCase())) || false;
      return { request, targetAttended };
    }).sort((a, b) => String(a.request.date || "").localeCompare(String(b.request.date || "")));
    dailyRecords.forEach((group) => { group.salaryInfo = getGroupSalary(group); });
    window.activeAbsensiHistoryReport = { dailyRecords, replacementDetails, salaryByDivision: [...salaryByDivision.values()].sort((a, b) => a.name.localeCompare(b.name, "id")), salaryByVolunteer: [...salaryByVolunteer.values()].sort((a, b) => a.name.localeCompare(b.name, "id")), fromDate, toDate, selectedDivisionId };
    const punchRecord = (group, type) => group.records.find((record) => record.punchType === type) || null;
    const punchTime = (record) => record ? escapeHtml(attendanceTime(record) || "Tercatat") : "Belum absen";
    const proofButton = (record, label) => record && (record.photoDataUrl || record.driveFileId)
      ? `<button type="button" onclick="openAbsensiProof('${escapeHtml(record.id)}')" class="rounded-lg bg-sky-50 px-2.5 py-1.5 font-bold text-sky-700"><i class="fa-solid fa-image mr-1"></i>${label}</button>`
      : '<span class="text-slate-400">-</span>';
    const replacementSection = window.appState.attendanceReplacementLoadError
      ? `<p class="mt-4 rounded-lg bg-rose-50 p-3 text-xs text-rose-700">${escapeHtml(window.appState.attendanceReplacementLoadError)} Laporan gaji pengganti tidak lengkap.</p>`
      : replacementDetails.length ? `<section class="mt-5"><h3 class="mb-2 text-sm font-bold text-slate-800">Penggantian diterima</h3><div class="space-y-2">${replacementDetails.map(({ request, targetAttended }) => `<article class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs"><div><p class="font-semibold text-slate-800">${escapeHtml(request.requesterName || "Relawan")} digantikan oleh ${escapeHtml(request.targetName || "Relawan")}</p><p class="mt-1 text-[10px] text-slate-500">${escapeHtml(formatDateID(request.date || ""))} · ${escapeHtml(request.requesterDivision || "Divisi")}${targetAttended ? " · Hadir" : " · Belum ada absen pengganti"}</p></div><div class="flex items-center gap-3"><strong class="text-emerald-700">${escapeHtml(formatRupiah(Number(request.dailySalary || 0)))}</strong>${canEdit ? `<button type="button" onclick="deleteAbsensiReplacement('${escapeHtml(request.id)}')" class="rounded-lg p-2 text-rose-600 hover:bg-rose-100" title="Hapus penggantian"><i class="fa-solid fa-trash"></i></button>` : ""}</div></article>`).join("")}</div></section>` : "";
    const salarySummary = salaryByDivision.size ? `<section class="mt-5 rounded-xl border border-emerald-100 bg-emerald-50/60 p-4"><h3 class="text-sm font-bold text-slate-800">Total gaji per divisi</h3><p class="mt-1 text-[10px] text-slate-500">Gaji dihitung dari hari hadir; pengganti memakai tarif divisi yang digantikan.</p><div class="mt-3 grid gap-2 sm:grid-cols-2">${[...salaryByDivision.values()].sort((a, b) => a.name.localeCompare(b.name, "id")).map((item) => `<div class="flex items-center justify-between gap-3 rounded-lg bg-white px-3 py-2"><span class="text-xs font-semibold text-slate-700">${escapeHtml(item.name)} <span class="text-[10px] font-normal text-slate-500">(${item.days} hari hadir)</span></span><strong class="text-xs text-emerald-700">${escapeHtml(formatRupiah(item.amount))}</strong></div>`).join("")}</div><div class="mt-3 flex justify-between border-t border-emerald-100 pt-3 text-xs font-bold text-slate-800"><span>Total semua divisi</span><span class="text-emerald-700">${escapeHtml(formatRupiah([...salaryByDivision.values()].reduce((sum, item) => sum + item.amount, 0)))}</span></div></section>` : "";
    const volunteerSalarySummary = salaryByVolunteer.size ? `<section class="mt-5 rounded-xl border border-sky-100 bg-sky-50/60 p-4"><h3 class="text-sm font-bold text-slate-800">Total gaji per relawan</h3><p class="mt-1 text-[10px] text-slate-500">Termasuk gaji saat relawan hadir sebagai pengganti.</p><div class="mt-3 grid gap-2 sm:grid-cols-2">${[...salaryByVolunteer.values()].sort((a, b) => a.name.localeCompare(b.name, "id")).map((item) => `<div class="flex items-center justify-between gap-3 rounded-lg bg-white px-3 py-2"><span class="text-xs font-semibold text-slate-700">${escapeHtml(item.name)} <span class="text-[10px] font-normal text-slate-500">(${item.days} hari dibayar)</span></span><strong class="text-xs text-sky-700">${escapeHtml(formatRupiah(item.amount))}</strong></div>`).join("")}</div><div class="mt-3 flex justify-between border-t border-sky-100 pt-3 text-xs font-bold text-slate-800"><span>Total gaji relawan</span><span class="text-sky-700">${escapeHtml(formatRupiah([...salaryByVolunteer.values()].reduce((sum, item) => sum + item.amount, 0)))}</span></div></section>` : "";
    content.innerHTML = `<div class="mb-4 flex flex-wrap items-end gap-3 rounded-xl border border-slate-100 bg-slate-50 p-3"><label for="absensiHistoryDivisionFilter" class="text-xs font-bold text-slate-700">Filter divisi<select id="absensiHistoryDivisionFilter" onchange="setAbsensiHistoryDivisionFilter(this.value)" class="mt-1 block min-w-44 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"><option value="">Semua divisi</option>${divisions.map((division) => `<option value="${escapeHtml(division.id)}" ${String(division.id) === selectedDivisionId ? "selected" : ""}>${escapeHtml(division.name || "Divisi")}</option>`).join("")}</select></label><label class="text-xs font-bold text-slate-700">Dari tanggal<input type="date" value="${escapeHtml(fromDate)}" onchange="setAbsensiHistoryDateFilter('from', this.value)" class="mt-1 block rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"></label><label class="text-xs font-bold text-slate-700">Sampai tanggal<input type="date" value="${escapeHtml(toDate)}" onchange="setAbsensiHistoryDateFilter('to', this.value)" class="mt-1 block rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"></label>${canEdit ? '<button type="button" onclick="printAbsensiHistoryReport()" class="rounded-lg bg-sky-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-sky-800"><i class="fa-solid fa-print mr-1"></i>Cetak laporan</button>' : ""}<span class="text-[11px] text-slate-500">${dailyRecords.length} catatan harian</span></div>${dailyRecords.length ? `<table class="w-full min-w-[920px] text-left text-xs"><thead class="bg-slate-50 text-[10px] uppercase text-slate-500"><tr><th class="px-3 py-3">Tanggal</th><th class="px-3 py-3">Relawan</th><th class="px-3 py-3">Pergi</th><th class="px-3 py-3">Pulang</th><th class="px-3 py-3">Divisi & Jam Kerja</th><th class="px-3 py-3">Status</th><th class="px-3 py-3">Gaji</th><th class="px-3 py-3">Bukti foto</th>${canEdit ? '<th class="px-3 py-3">Aksi</th>' : ""}</tr></thead><tbody class="divide-y divide-slate-100">${dailyRecords.map((group) => {
      const pergi = punchRecord(group, "pergi");
      const pulang = punchRecord(group, "pulang");
      const manual = group.records.filter((record) => !record.punchType);
      const statuses = [...new Set(group.records.map((record) => record.status).filter(Boolean))];
      const status = statuses.length ? statuses.join(" / ") : "-";
      const hours = group.workHours || [pergi?.workHours, pulang?.workHours].find(Boolean) || "-";
      const salaryInfo = getGroupSalary(group);
      return `<tr><td class="px-3 py-3 whitespace-nowrap">${escapeHtml(formatDateID(group.date))}</td><td class="px-3 py-3 font-semibold">${escapeHtml(group.name)}</td><td class="px-3 py-3"><span class="font-bold text-slate-700">${punchTime(pergi)}</span>${manual.length && !pergi ? '<div class="text-[10px] text-slate-400">Manual</div>' : ""}</td><td class="px-3 py-3 font-bold text-slate-700">${punchTime(pulang)}</td><td class="px-3 py-3">${escapeHtml(group.divisionName)}<div class="mt-1 text-[10px] text-slate-400">${escapeHtml(hours)}</div></td><td class="px-3 py-3"><span class="rounded-full bg-sky-50 px-2 py-1 font-semibold text-sky-700">${escapeHtml(status)}</span></td><td class="px-3 py-3 font-semibold text-emerald-700">${escapeHtml(formatRupiah(salaryInfo.amount))}${salaryInfo.replacement ? `<div class="mt-1 text-[9px] text-slate-500">Tarif ${escapeHtml(salaryInfo.replacement.requesterDivision || "divisi pengganti")}</div>` : ""}</td><td class="px-3 py-3"><div class="flex flex-wrap gap-1">${proofButton(pergi, "Pergi")}${proofButton(pulang, "Pulang")}${manual.map((record) => proofButton(record, "Manual")).join("")}</div></td>${canEdit ? `<td class="px-3 py-3"><div class="flex gap-1">${group.records.map((record) => `<button type="button" onclick="deleteAbsensiRecord('${escapeHtml(record.id)}')" class="rounded-lg p-2 text-rose-600 hover:bg-rose-50" title="Hapus ${record.punchType === "pulang" ? "absen pulang" : record.punchType === "pergi" ? "absen pergi" : "catatan"}"><i class="fa-solid fa-trash"></i></button>`).join("")}</div></td>` : ""}</tr>`;
    }).join("")}</tbody></table>` : empty(selectedDivisionId ? "Belum ada catatan kehadiran untuk divisi ini." : "Belum ada catatan kehadiran.")}${volunteerSalarySummary}${salarySummary}${replacementSection}`;
    return;
  }
  content.innerHTML = volunteers.length ? `<table class="w-full min-w-[680px] text-left text-xs"><thead class="bg-slate-50 text-[10px] uppercase text-slate-500"><tr><th class="px-3 py-3">Nama relawan</th><th class="px-3 py-3">Email</th><th class="px-3 py-3">Divisi</th><th class="px-3 py-3">Jam kerja</th><th class="px-3 py-3">Detail</th>${canEdit ? '<th class="px-3 py-3">Aksi</th>' : ""}</tr></thead><tbody class="divide-y divide-slate-100">${volunteers.map((person) => { const division = divisions.find((item) => String(item.id) === String(person.divisionId)); const start = person.workStart || division?.start; const end = person.workEnd || division?.end; const hours = start && end ? `${start} - ${end}` : "-"; return `<tr class="${person.active === false ? "opacity-50" : ""}"><td class="px-3 py-3 font-semibold text-slate-800">${escapeHtml(person.name || "-")}${person.active === false ? '<span class="ml-2 rounded-full bg-slate-100 px-2 py-1 text-[9px] text-slate-500">Nonaktif</span>' : ""}</td><td class="px-3 py-3 text-slate-500">${escapeHtml(person.email || "Belum diatur")}</td><td class="px-3 py-3">${escapeHtml(person.divisionName || "Belum ditempatkan")}</td><td class="px-3 py-3">${escapeHtml(hours)}</td><td class="px-3 py-3"><button type="button" onclick="openAbsensiVolunteerDetail('${escapeHtml(person.id)}')" class="rounded-lg bg-sky-50 px-3 py-2 font-bold text-sky-700 hover:bg-sky-100"><i class="fa-solid fa-eye mr-1"></i>Detail</button></td>${canEdit ? `<td class="px-3 py-3 whitespace-nowrap"><button type="button" onclick="openAbsensiVolunteerModal('${escapeHtml(person.id)}')" class="rounded-lg p-2 text-sky-700 hover:bg-sky-50" title="Edit"><i class="fa-solid fa-pen"></i></button><button type="button" onclick="deleteAbsensiVolunteer('${escapeHtml(person.id)}')" class="rounded-lg p-2 text-rose-600 hover:bg-rose-50" title="Hapus relawan"><i class="fa-solid fa-trash-can"></i></button></td>` : ""}</tr>`; }).join("")}</tbody></table>` : empty("Belum ada relawan. Tambahkan relawan untuk mulai mencatat kehadiran.");
};

window.closeAbsensiModal = function (id) {
  if (id === "absensiProofModal" && window.activeAbsensiProofObjectUrl) {
    URL.revokeObjectURL(window.activeAbsensiProofObjectUrl);
    window.activeAbsensiProofObjectUrl = "";
  }
  document.getElementById(id)?.classList.add("hidden");
  document.getElementById(id)?.classList.remove("flex");
};

window.openAbsensiVolunteerModal = function (id = "") {
  if (!requireEditPermission()) return;
  const volunteer = (window.appState.attendanceVolunteers || []).find((item) => String(item.id) === String(id));
  document.getElementById("absensiVolunteerModalTitle").textContent = volunteer ? "Edit Relawan" : "Tambah Relawan";
  document.getElementById("absensiVolunteerId").value = volunteer?.id || "";
  document.getElementById("absensiVolunteerName").value = volunteer?.name || "";
  const emailInput = document.getElementById("absensiVolunteerEmail");
  emailInput.value = volunteer?.email || "";
  emailInput.disabled = Boolean(volunteer?.email);
  emailInput.required = !volunteer?.email;
  document.getElementById("absensiVolunteerDivision").innerHTML = '<option value="">Belum ditempatkan</option>' + (window.appState.attendanceDivisions || []).map((division) => `<option value="${escapeHtml(division.id)}">${escapeHtml(division.name)}</option>`).join("");
  document.getElementById("absensiVolunteerDivision").value = volunteer?.divisionId || "";
  document.getElementById("absensiVolunteerPhone").value = volunteer?.phone || "";
  document.getElementById("absensiVolunteerPlate").value = volunteer?.platNomor || "";
  window.updateAbsensiVolunteerDriverFields();
  document.getElementById("absensiVolunteerModal").classList.remove("hidden");
  document.getElementById("absensiVolunteerModal").classList.add("flex");
};

window.updateAbsensiVolunteerDriverFields = function () {
  const divisionSelect = document.getElementById("absensiVolunteerDivision");
  const divisionId = divisionSelect?.value || "";
  const division = (window.appState.attendanceDivisions || []).find((item) => String(item.id) === String(divisionId));
  const divisionName = division?.name || divisionSelect?.selectedOptions?.[0]?.textContent || "";
  const isDriver = String(divisionName).trim().toLowerCase() === "driver";
  const wrap = document.getElementById("absensiVolunteerDriverFields");
  const phone = document.getElementById("absensiVolunteerPhone");
  const plate = document.getElementById("absensiVolunteerPlate");
  wrap?.classList.toggle("hidden", !isDriver);
  if (phone) phone.required = isDriver;
  if (plate) plate.required = isDriver;
};

window.saveAbsensiVolunteer = async function (event) {
  event.preventDefault();
  if (!requireEditPermission()) return;
  const existingId = document.getElementById("absensiVolunteerId").value;
  const existing = (window.appState.attendanceVolunteers || []).find((item) => String(item.id) === String(existingId));
  const email = String(document.getElementById("absensiVolunteerEmail").value || "").trim().toLowerCase();
  const id = existingId || email;
  const division = (window.appState.attendanceDivisions || []).find((item) => String(item.id) === document.getElementById("absensiVolunteerDivision").value);
  const needsLoginProvisioning = !existing?.email;
  const divisionName = division?.name || document.getElementById("absensiVolunteerDivision")?.selectedOptions?.[0]?.textContent || "";
  const isDriverDivision = String(divisionName).trim().toLowerCase() === "driver";
  const phone = String(document.getElementById("absensiVolunteerPhone")?.value || "").trim();
  const platNomor = String(document.getElementById("absensiVolunteerPlate")?.value || "").trim().toUpperCase();
  if (isDriverDivision && (!phone || !platNomor)) return showToast("Isi nomor telepon dan plat kendaraan driver", "error");
  const data = { name: document.getElementById("absensiVolunteerName").value.trim(), email: existing?.email || email, phone: isDriverDivision ? phone : existing?.phone || "", platNomor: isDriverDivision ? platNomor : "", divisionId: division?.id || "", divisionName, workStart: division?.start || "", workEnd: division?.end || "", dailySalary: Number(division?.dailySalary || 0), shiftId: "", shiftName: "", active: true, updatedAt: new Date().toISOString() };
  if (!data.name) return showToast("Nama relawan wajib diisi", "error");
  if (needsLoginProvisioning && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showToast("Masukkan alamat email yang valid", "error");
  if (needsLoginProvisioning && window.appState.appUsers?.some((item) => normalizeAccountEmail(item.email) === email)) return showToast("Email sudah terdaftar sebagai akun aplikasi", "error");
  if (needsLoginProvisioning && (window.appState.attendanceVolunteers || []).some((item) => String(item.email || "").toLowerCase() === email && String(item.id) !== String(id))) return showToast("Email sudah dipakai relawan lain", "error");
  try {
    if (needsLoginProvisioning) {
      const accountRef = doc(db, "app_users", email);
      if ((await getDoc(accountRef)).exists()) return showToast("Email sudah terdaftar sebagai akun aplikasi", "error");
      await setDoc(accountRef, { email, role: USER_ROLES.VOLUNTEER, active: true, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
      try {
        data.authUid = auth.currentUser?.uid || "";
        await setDoc(doc(db, "attendance_volunteers", id), data, { merge: true });
      } catch (saveError) {
        await deleteDoc(accountRef).catch(() => {});
        throw saveError;
      }
    } else {
      data.authUid = existing?.authUid || "";
      await setDoc(doc(db, "attendance_volunteers", id), data, { merge: true });
      if (existing?.authUid) await setDoc(doc(db, "attendance_logins", data.email), { authUid: existing.authUid, volunteerId: id, email: data.email, updatedAt: new Date().toISOString() });
    }
    closeAbsensiModal("absensiVolunteerModal");
    showToast(needsLoginProvisioning ? "Relawan terdaftar. Login memakai akun Google dengan email tersebut." : "Data relawan berhasil disimpan", "success");
  } catch (error) {
    const message = error.code === "auth/email-already-in-use"
      ? "Email ini sudah terdaftar di Firebase Auth."
      : error.message || "Data relawan gagal disimpan";
    showToast(message, "error");
  }
};

window.deleteAbsensiVolunteer = async function (id) {
  if (!requireEditPermission() || !(await showConfirmModal("Hapus relawan ini beserta akses login-nya? Riwayat absensi yang sudah tercatat tetap disimpan.", "Ya, hapus relawan"))) return;
  const person = (window.appState.attendanceVolunteers || []).find((item) => String(item.id) === String(id));
  if (!person) return;
  try {
    await deleteDoc(doc(db, "attendance_volunteers", String(id)));
    if (person.email) {
      const email = String(person.email).toLowerCase();
      await deleteDoc(doc(db, "attendance_logins", email)).catch(() => {});
      await deleteDoc(doc(db, "app_users", email));
    }
    await showSuccessModal("Relawan berhasil dihapus.");
  } catch (error) { showToast(error.message || "Relawan gagal dihapus", "error"); }
};

window.openAbsensiVolunteerDetail = function (id) {
  const person = (window.appState.attendanceVolunteers || []).find((item) => String(item.id) === String(id));
  if (!person) return showToast("Data relawan tidak ditemukan", "error");
  window.activeAbsensiVolunteerDetailId = String(person.id);
  document.getElementById("absensiDetailName").textContent = person.name || "Detail Relawan";
  const division = (window.appState.attendanceDivisions || []).find((item) => String(item.id) === String(person.divisionId));
  const workHours = person.workStart || division?.start ? `${person.workStart || division?.start || "--:--"} - ${person.workEnd || division?.end || "--:--"}` : "";
  document.getElementById("absensiDetailMeta").textContent = [person.email || "", person.divisionName || "", workHours].filter(Boolean).join(" - ");
  const endDate = document.getElementById("absensiDetailEndDate");
  if (!endDate.value) endDate.value = getLocalDateString();
  window.renderAbsensiVolunteerDetail();
  document.getElementById("absensiVolunteerDetailModal").classList.remove("hidden");
  document.getElementById("absensiVolunteerDetailModal").classList.add("flex");
};

window.renderAbsensiVolunteerDetail = function () {
  const volunteerId = window.activeAbsensiVolunteerDetailId;
  const endValue = document.getElementById("absensiDetailEndDate")?.value || getLocalDateString();
  if (!volunteerId) return;
  const end = new Date(`${endValue}T12:00:00`);
  if (Number.isNaN(end.getTime())) return;
  const start = new Date(end);
  start.setDate(start.getDate() - 13);
  const startValue = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}-${String(start.getDate()).padStart(2, "0")}`;
  const matches = (window.appState.attendanceRecords || [])
    .filter((record) => String(record.volunteerId) === String(volunteerId) && String(record.workDate || record.date || "") >= startValue && String(record.workDate || record.date || "") <= endValue)
    .sort((a, b) => String(b.workDate || b.date || "").localeCompare(String(a.workDate || a.date || "")));
  const groupedMatches = new Map();
  matches.forEach((record) => {
    const workDate = record.workDate || record.date || "";
    const key = `${workDate}|${String(record.volunteerName || "").trim().toLowerCase()}`;
    if (!groupedMatches.has(key)) groupedMatches.set(key, { date: workDate, records: [] });
    groupedMatches.get(key).records.push(record);
  });
  const dailyMatches = [...groupedMatches.values()];
  const presentCount = dailyMatches.filter((group) => group.records.some((record) => ["hadir", "terlambat"].includes(String(record.status || "").toLowerCase()))).length;
  const timeLabel = (record) => {
    if (record.time) return record.time;
    const date = record.createdAt?.toDate ? record.createdAt.toDate() : new Date(record.createdAt || "");
    return Number.isNaN(date.getTime()) ? "-" : new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit" }).format(date);
  };
  document.getElementById("absensiDetailPresentCount").textContent = String(presentCount);
  document.getElementById("absensiDetailTotalCount").textContent = String(dailyMatches.length);
  document.getElementById("absensiDetailRecords").innerHTML = dailyMatches.length
    ? `<table class="w-full min-w-[620px] text-left text-xs"><thead class="bg-slate-50 text-[10px] uppercase text-slate-500"><tr><th class="px-3 py-3">Tanggal</th><th class="px-3 py-3">Pergi</th><th class="px-3 py-3">Pulang</th><th class="px-3 py-3">Status</th><th class="px-3 py-3">Jam kerja</th><th class="px-3 py-3">Bukti</th></tr></thead><tbody class="divide-y divide-slate-100">${dailyMatches.map((group) => {
      const pergi = group.records.find((record) => record.punchType === "pergi");
      const pulang = group.records.find((record) => record.punchType === "pulang");
      const status = [...new Set(group.records.map((record) => record.status).filter(Boolean))].join(" / ") || "-";
      const proof = (record, label) => record && (record.photoDataUrl || record.driveFileId) ? `<button type="button" onclick="openAbsensiProof('${escapeHtml(record.id)}')" class="rounded-lg bg-sky-50 px-2 py-1.5 font-bold text-sky-700">${label}</button>` : '<span class="text-slate-400">-</span>';
      const hours = [pergi?.workHours, pulang?.workHours].find(Boolean) || "-";
      return `<tr><td class="px-3 py-3 whitespace-nowrap">${escapeHtml(formatDateID(group.date))}</td><td class="px-3 py-3 font-semibold">${pergi ? escapeHtml(timeLabel(pergi)) : "-"}</td><td class="px-3 py-3 font-semibold">${pulang ? escapeHtml(timeLabel(pulang)) : "-"}</td><td class="px-3 py-3">${escapeHtml(status)}</td><td class="px-3 py-3">${escapeHtml(hours)}</td><td class="px-3 py-3"><div class="flex gap-1">${proof(pergi, "Pergi")}${proof(pulang, "Pulang")}</div></td></tr>`;
    }).join("")}</tbody></table>`
    : '<div class="rounded-xl bg-slate-50 p-6 text-center text-xs text-slate-500">Belum ada catatan absen pada periode ini.</div>';
};

window.openAbsensiProof = function (recordId) {
  const record = (window.appState.attendanceRecords || []).find((item) => String(item.id) === String(recordId));
  if (!record?.photoDataUrl && !record?.driveFileId) return showToast("Foto bukti absensi tidak tersedia", "error");
  window.activeAbsensiProofRecordId = String(recordId);
  const image = document.getElementById("absensiProofImage");
  if (window.activeAbsensiProofObjectUrl) URL.revokeObjectURL(window.activeAbsensiProofObjectUrl);
  window.activeAbsensiProofObjectUrl = "";
  image.onerror = () => {
    image.onerror = null;
    if (record.driveUrl) image.src = record.driveUrl;
  };
  image.src = record.photoDataUrl || record.driveUrl || `https://drive.google.com/thumbnail?id=${encodeURIComponent(record.driveFileId)}&sz=w1200`;
  if (!record.photoDataUrl && record.driveFileId) {
    const openedRecordId = String(recordId);
    (async () => {
      try {
        const accessToken = window.appState.driveAccessToken || await authorizeGoogleDrive();
        const response = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(record.driveFileId)}?alt=media`, {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!response.ok) throw new Error(`Drive mengembalikan status ${response.status}`);
        const blob = await response.blob();
        if (window.activeAbsensiProofRecordId !== openedRecordId) return;
        window.activeAbsensiProofObjectUrl = URL.createObjectURL(blob);
        image.src = window.activeAbsensiProofObjectUrl;
      } catch (error) {
        console.warn("Foto absensi tidak dapat dimuat melalui Drive API:", error);
        showToast(error.message || "Foto gagal dimuat dari Google Drive", "error");
      }
    })();
  }
  const recordedAt = record.createdAt?.toDate ? record.createdAt.toDate() : new Date(record.createdAt || "");
  const time = record.time || (Number.isNaN(recordedAt.getTime()) ? "" : new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit" }).format(recordedAt));
  const punchLabel = record.punchType === "pulang" ? "Absen Pulang" : record.punchType === "pergi" ? "Absen Pergi" : "Absensi";
  document.getElementById("absensiProofMeta").textContent = `${record.volunteerName || "Relawan"} - ${punchLabel} - ${formatDateID(record.date || "")}${time ? ` pukul ${time}` : ""}`;
  document.getElementById("absensiProofLocation").textContent = Number.isFinite(Number(record.distanceMeters))
    ? `Jarak dari titik dapur saat absen: ${Math.round(Number(record.distanceMeters))} meter (radius ${record.radiusMeters || "-"} meter).`
    : "Koordinat lokasi tidak tersedia.";
  const link = document.getElementById("absensiProofMapLink");
  const hasCoordinates = Number.isFinite(Number(record.latitude)) && Number.isFinite(Number(record.longitude));
  link.href = hasCoordinates ? `https://www.google.com/maps?q=${encodeURIComponent(record.latitude)},${encodeURIComponent(record.longitude)}` : "#";
  link.classList.toggle("hidden", !hasCoordinates);
  const driveLink = document.getElementById("absensiProofDriveLink");
  driveLink.classList.toggle("hidden", !record.driveFileId);
  driveLink.href = record.driveUrl || (record.driveFileId ? `https://drive.google.com/file/d/${encodeURIComponent(record.driveFileId)}/view` : "#");
  document.getElementById("absensiProofModal").classList.remove("hidden");
  document.getElementById("absensiProofModal").classList.add("flex");
};

window.openAbsensiDivisionModal = function (id = "") {
  if (!requireEditPermission()) return;
  const division = (window.appState.attendanceDivisions || []).find((item) => String(item.id) === String(id));
  document.getElementById("absensiDivisionModalTitle").textContent = division ? "Edit Divisi" : "Tambah Divisi";
  document.getElementById("absensiDivisionId").value = division?.id || "";
  document.getElementById("absensiDivisionName").value = division?.name || "";
  const initialShift = division?.shifts?.[0];
  document.getElementById("absensiDivisionWorkStart").value = division?.start || initialShift?.start || "";
  document.getElementById("absensiDivisionWorkEnd").value = division?.end || initialShift?.end || "";
  document.getElementById("absensiDivisionDailySalary").value = Number(division?.dailySalary ?? 0).toLocaleString("id-ID");
  window.updateAbsensiDivisionHoursHint();
  document.getElementById("absensiDivisionModal").classList.remove("hidden");
  document.getElementById("absensiDivisionModal").classList.add("flex");
};

window.updateAbsensiDivisionHoursHint = function () {
  const start = document.getElementById("absensiDivisionWorkStart")?.value || "";
  const end = document.getElementById("absensiDivisionWorkEnd")?.value || "";
  document.getElementById("absensiDivisionHoursHint")?.classList.toggle("hidden", !(start && end && end <= start));
};

window.formatAbsensiDivisionSalaryInput = function (input) {
  if (!input) return;
  const digits = String(input.value || "").replace(/\D/g, "");
  input.value = digits ? Number(digits).toLocaleString("id-ID") : "";
};

window.saveAbsensiDivision = async function (event) {
  event.preventDefault();
  if (!requireEditPermission()) return;
  const id = document.getElementById("absensiDivisionId").value || doc(collection(db, "attendance_divisions")).id;
  const previous = (window.appState.attendanceDivisions || []).find((item) => String(item.id) === String(id));
  const workStart = document.getElementById("absensiDivisionWorkStart").value;
  const workEnd = document.getElementById("absensiDivisionWorkEnd").value;
  const dailySalary = Number(document.getElementById("absensiDivisionDailySalary").value.replace(/\D/g, ""));
  const data = { name: document.getElementById("absensiDivisionName").value.trim(), start: workStart, end: workEnd, dailySalary, shifts: [], updatedAt: new Date().toISOString() };
  if (!data.name) return showToast("Nama divisi wajib diisi", "error");
  if (!workStart || !workEnd || workStart === workEnd) return showToast("Isi jam kerja yang valid", "error");
  if (!Number.isSafeInteger(dailySalary) || dailySalary < 0) return showToast("Isi gaji harian yang valid", "error");
  try {
    const assigned = (window.appState.attendanceVolunteers || []).filter((person) => String(person.divisionId) === String(id));
    const batch = writeBatch(db);
    batch.set(doc(db, "attendance_divisions", id), data, { merge: true });
    assigned.forEach((person) => batch.set(doc(db, "attendance_volunteers", String(person.id)), { workStart, workEnd, dailySalary, shiftId: "", shiftName: "", updatedAt: new Date().toISOString() }, { merge: true }));
    await batch.commit();
    await writeDashboardAudit("attendance_divisions", id, previous ? "ubah" : "tambah", previous || {}, data);
    closeAbsensiModal("absensiDivisionModal");
    showToast("Data divisi berhasil disimpan", "success");
  } catch (error) { showToast(error.message || "Data divisi gagal disimpan", "error"); }
};

window.deleteAbsensiDivision = async function (id) {
  if (!requireEditPermission()) return;
  const people = (window.appState.attendanceVolunteers || []).filter((item) => String(item.divisionId) === String(id)).length;
  if (people) return showToast("Pindahkan relawan dari divisi ini sebelum menghapusnya", "error");
  if (!(await showConfirmModal("Hapus divisi ini?", "Ya, hapus divisi"))) return;
  try { await deleteDoc(doc(db, "attendance_divisions", String(id))); await showSuccessModal("Divisi berhasil dihapus."); }
  catch (error) { showToast(error.message || "Divisi gagal dihapus", "error"); }
};

window.openAbsensiRecordModal = function () {
  if (!requireEditPermission()) return;
  const volunteers = window.appState.attendanceVolunteers || [];
  if (!volunteers.length) return showToast("Tambahkan relawan terlebih dahulu", "error");
  document.getElementById("absensiRecordVolunteer").innerHTML = volunteers.map((person) => `<option value="${escapeHtml(person.id)}">${escapeHtml(person.name)}${person.divisionName ? ` - ${escapeHtml(person.divisionName)}` : ""}</option>`).join("");
  document.getElementById("absensiRecordDate").value = getLocalDateString();
  document.getElementById("absensiRecordStatus").value = "Hadir";
  document.getElementById("absensiRecordNote").value = "";
  document.getElementById("absensiRecordModal").classList.remove("hidden");
  document.getElementById("absensiRecordModal").classList.add("flex");
};

window.saveAbsensiRecord = async function (event) {
  event.preventDefault();
  if (!requireEditPermission()) return;
  const volunteer = (window.appState.attendanceVolunteers || []).find((item) => String(item.id) === document.getElementById("absensiRecordVolunteer").value);
  if (!volunteer) return showToast("Relawan tidak ditemukan", "error");
  const id = doc(collection(db, "attendance_records")).id;
  const date = document.getElementById("absensiRecordDate").value;
  const data = { date, workDate: date, volunteerId: volunteer.id, volunteerUid: volunteer.authUid || "", volunteerName: volunteer.name, divisionId: volunteer.divisionId || "", divisionName: volunteer.divisionName || "", workHours: [volunteer.workStart, volunteer.workEnd].filter(Boolean).join(" - "), status: document.getElementById("absensiRecordStatus").value, note: document.getElementById("absensiRecordNote").value.trim(), createdAt: new Date().toISOString(), createdBy: window.appState.user?.email || "" };
  try {
    await setDoc(doc(db, "attendance_records", id), data);
    closeAbsensiModal("absensiRecordModal");
    showToast("Kehadiran berhasil dicatat", "success");
  } catch (error) { showToast(error.message || "Kehadiran gagal dicatat", "error"); }
};

window.deleteAbsensiRecord = async function (id) {
  if (!requireEditPermission() || !(await showConfirmModal("Hapus catatan kehadiran ini?", "Ya, hapus catatan"))) return;
  try { await deleteDoc(doc(db, "attendance_records", String(id))); await showSuccessModal("Catatan kehadiran berhasil dihapus."); }
  catch (error) { showToast(error.message || "Catatan gagal dihapus", "error"); }
};

window.deleteAbsensiReplacement = async function (id) {
  if (!requireEditPermission() || !(await showConfirmModal("Hapus catatan penggantian ini? Penggantian ini juga tidak akan dihitung pada total gaji.", "Ya, hapus penggantian"))) return;
  try {
    await deleteDoc(doc(db, "attendance_replacements", String(id)));
    await showSuccessModal("Catatan penggantian berhasil dihapus.");
  } catch (error) {
    showToast(error.message || "Catatan penggantian gagal dihapus", "error");
  }
};

function renderBarangTable() {
  const tbody = document.getElementById("barangTableBody");
  if (!tbody) return;
  const pagination = document.getElementById("barangPagination");

  const currentItems = getCurrentBarangItems();
  const operationalSummary = document.getElementById("operationalSummary");
  const operationalStockNotice = document.getElementById("operationalStockNotice");
  operationalStockNotice?.classList.toggle("hidden", !isOperationalPage());
  if (operationalSummary) {
    operationalSummary.classList.toggle("hidden", !isOperationalPage());
    if (isOperationalPage()) {
      const total = currentItems.length;
      const pending = currentItems.filter((item) => item.statusAdmin !== "ACC").length;
      const pendingAccountant = currentItems.filter((item) => item.statusAdmin === "ACC" && item.statusSuperAdmin !== "ACC").length;
      const totalValue = currentItems.reduce((sum, item) => sum + Number(item.harga || 0) * Number(item.kebutuhan || 0), 0);
      operationalSummary.innerHTML = `
        <article class="rounded-2xl border border-sky-100 bg-sky-50/80 p-4"><p class="text-[10px] font-bold uppercase tracking-wide text-sky-700">Jenis barang</p><p class="mt-1 text-2xl font-bold text-slate-900">${total.toLocaleString("id-ID")}</p><p class="mt-1 text-[11px] text-slate-500">Barang operasional terdaftar</p></article>
        <article class="rounded-2xl border border-amber-100 bg-amber-50/80 p-4"><p class="text-[10px] font-bold uppercase tracking-wide text-amber-700">Menunggu admin</p><p class="mt-1 text-2xl font-bold text-slate-900">${pending.toLocaleString("id-ID")}</p><p class="mt-1 text-[11px] text-slate-500">Perlu persetujuan awal</p></article>
        <article class="rounded-2xl border border-violet-100 bg-violet-50/80 p-4"><p class="text-[10px] font-bold uppercase tracking-wide text-violet-700">Menunggu akuntan</p><p class="mt-1 text-2xl font-bold text-slate-900">${pendingAccountant.toLocaleString("id-ID")}</p><p class="mt-1 text-[11px] text-slate-500">Sudah disetujui admin</p></article>
        <article class="rounded-2xl border border-emerald-100 bg-emerald-50/80 p-4"><p class="text-[10px] font-bold uppercase tracking-wide text-emerald-700">Nilai kebutuhan</p><p class="mt-1 text-xl font-bold text-slate-900">${formatRupiah(totalValue)}</p><p class="mt-1 text-[11px] text-slate-500">Harga satuan dikali kebutuhan</p></article>`;
    }
  }
  const currentItemsLoaded = isOperationalPage()
    ? window.appState.barangOperasionalLoaded
    : window.appState.barangLoaded;
  const deleteType = isOperationalPage() ? "operasional" : "barang";
  const readOnly = window.appState.access?.role === USER_ROLES.NUTRITIONIST;
  const accountant = window.appState.access?.role === USER_ROLES.ACCOUNTANT;
  const addButton = document.querySelector('button[onclick="openModalBarang()"]');
  if (addButton) {
    addButton.classList.toggle("hidden", readOnly);
    if (isOperationalPage()) {
      const label = addButton.querySelector("span");
      if (label) label.textContent = "Tambah Barang Operasional";
    }
  }
  if (!currentItemsLoaded) {
    tbody.innerHTML = `<tr><td colspan="8" class="px-5 py-10 text-center"><span class="inline-flex items-center gap-2 rounded-xl bg-sky-50 px-4 py-3 text-xs font-semibold text-sky-700"><i class="fa-solid fa-spinner fa-spin"></i>Memuat data barang dari Firebase...</span></td></tr>`;
    if (pagination) pagination.innerHTML = "";
    return;
  }
  if (isOperationalPage() && window.appState.barangOperasionalError) {
    tbody.innerHTML = `<tr><td colspan="8" class="px-5 py-8 text-center text-xs font-semibold text-amber-800">${escapeHtml(window.appState.barangOperasionalError)}</td></tr>`;
    if (pagination) pagination.innerHTML = "";
    return;
  }

  const searchTerm = (
    document.getElementById("searchBarang")?.value || ""
  ).toLowerCase();
  const filterTipe =
    document.getElementById("filterTipeBarang")?.value || "ALL";
  const dateFrom =
    document.getElementById("filterTanggalMulaiBarang")?.value || "";
  const dateTo =
    document.getElementById("filterTanggalAkhirBarang")?.value || "";
  const filterKey = `${isOperationalPage() ? "operasional" : "bahan_baku"}|${searchTerm}|${filterTipe}|${dateFrom}|${dateTo}`;
  if (window.appState.barangFilterKey !== filterKey) {
    window.appState.barangFilterKey = filterKey;
    window.appState.barangPage = 1;
  }

  const filtered = currentItems.filter((item) => {
    const name = (item.nama || item.name || "").toLowerCase();
    const matchesSearch = name.includes(searchTerm);
    const matchesTipe = filterTipe === "ALL" || item.tipe === filterTipe;
    const itemDate = String(item.tanggal || "");
    const matchesDate =
      (!dateFrom || itemDate >= dateFrom) && (!dateTo || itemDate <= dateTo);
    return matchesSearch && matchesTipe && matchesDate;
  });

  if (!filtered.length) {
    const isOperational = isOperationalPage();
    const hasFilters = Boolean(searchTerm || filterTipe !== "ALL" || dateFrom || dateTo);
    tbody.innerHTML = `<tr><td colspan="8" class="px-4 py-10 sm:px-6"><div class="mx-auto flex max-w-xl flex-col items-center text-center"><span class="flex h-14 w-14 items-center justify-center rounded-2xl ${isOperational ? "bg-sky-50 text-sky-700" : "bg-slate-100 text-slate-500"}"><i class="fa-solid ${hasFilters ? "fa-magnifying-glass" : isOperational ? "fa-toolbox" : "fa-box-open"} text-xl"></i></span><h3 class="mt-4 text-sm font-bold text-slate-800">${hasFilters ? "Barang tidak ditemukan" : isOperational ? "Belum ada barang operasional" : "Belum ada data barang"}</h3><p class="mt-1 max-w-md text-xs leading-5 text-slate-500">${hasFilters ? "Coba ubah kata pencarian atau rentang tanggal." : isOperational ? "Tambahkan barang operasional dari Master Barang agar daftar kebutuhan, persetujuan, dan penerimaannya tercatat di sini." : "Tambahkan data barang untuk mulai mengelola kebutuhan dan persetujuannya."}</p>${!hasFilters && isOperational ? `<div class="mt-4 flex flex-wrap justify-center gap-2"><button type="button" onclick="openModalBarang()" class="inline-flex min-h-10 items-center gap-2 rounded-xl bg-sky-600 px-4 text-xs font-bold text-white hover:bg-sky-700"><i class="fa-solid fa-plus"></i>Tambah barang operasional</button><a href="./master-barang.html" class="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-700 hover:bg-slate-50"><i class="fa-solid fa-list-check"></i>Buka Master Barang</a></div>` : ""}</div></td></tr>`;
    if (pagination) pagination.innerHTML = "";
    return;
  }

  const pageSize = Number(window.appState.barangPageSize) || 10;
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  window.appState.barangPage = Math.min(
    pageCount,
    Math.max(1, Number(window.appState.barangPage) || 1),
  );
  const pageStart = (window.appState.barangPage - 1) * pageSize;
  const visibleItems = filtered.slice(pageStart, pageStart + pageSize);
  tbody.innerHTML = visibleItems
    .map((item) => {
      const latestArrival = getLatestArrival(item);
      const firebasePhoto =
        item.statusAdmin === "ACC"
          ? latestArrival?.photoDataUrl ||
            (latestArrival?.photoId
              ? window.appState.arrivalPhotoCache?.[latestArrival.photoId]
              : "") ||
            latestArrival?.photoUrl ||
            item.fotoPenerimaan ||
            item.foto ||
            item.fotoUrl ||
            item.imageUrl ||
            (latestArrival?.photoId ? "" : item.img) ||
            ""
          : "";
      const photo = firebasePhoto
        ? `<img src="${escapeHtml(firebasePhoto)}" alt="Foto ${escapeHtml(item.nama || item.name || "barang")}" loading="lazy" class="w-10 h-10 rounded-xl object-cover border border-slate-200 group-hover:scale-105 transition-transform" onerror="this.outerHTML='<span class=&quot;flex w-10 h-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-100 text-slate-400&quot;><i class=&quot;fa-solid fa-box&quot;></i></span>'">`
        : latestArrival?.photoId && item.statusAdmin === "ACC"
          ? `<span data-arrival-photo-id="${escapeHtml(latestArrival.photoId)}" class="flex w-10 h-10 items-center justify-center rounded-xl border border-sky-100 bg-sky-50 text-sky-600"><i class="fa-solid fa-spinner fa-spin"></i></span>`
          : `<span class="flex w-10 h-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-100 text-slate-400"><i class="fa-solid fa-box"></i></span>`;
      return `
        <tr class="hover:bg-slate-50/80 transition-colors">
          <td class="py-3 px-5">
            <div class="flex items-center gap-3 cursor-pointer group" onclick="openDetailBarang('${item.id}')">
              ${photo}
              <div>
                <p class="font-bold text-slate-800 group-hover:text-sky-600 transition-colors">${item.nama || item.name || "-"}</p>
                <p class="text-[10px] text-slate-400">ID: ${item.id}</p>
              </div>
            </div>
          </td>
          <td class="py-3 px-5 font-medium text-slate-600">${item.tanggal || "-"}</td>
          <td class="py-3 px-5 font-bold text-slate-800">${formatRupiah(item.harga)}</td>
          <td class="py-3 px-5 text-center font-medium">
            <span class="text-slate-800 font-bold">${item.kebutuhan || 0} ${item.satuan || ""}</span> / 
            <span class="text-emerald-600 font-bold">${getItemReceivedQuantity(item)} ${item.satuan || ""}</span>
          </td>
          <td class="py-3 px-5 text-center">
            <span class="px-2.5 py-1 rounded-full text-[10px] font-bold ${item.tipe === "Utama" ? "bg-sky-100 text-sky-700" : "bg-purple-100 text-purple-700"}">${item.tipe || "Utama"}</span>
          </td>
          <td class="py-3 px-5 text-center">
            <span class="px-2.5 py-1 rounded-full text-[10px] font-bold ${item.statusAdmin === "ACC" ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}">${item.statusAdmin || "Pending"}</span>
          </td>
          <td class="py-3 px-5 text-center">
            <span class="px-2.5 py-1 rounded-full text-[10px] font-bold ${item.statusSuperAdmin === "ACC" ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}">${item.statusSuperAdmin || "Pending"}</span>
          </td>
          <td class="py-3 px-5 text-right space-x-1">
            ${accountant ? `<button onclick="openDetailBarang('${item.id}')" class="p-2 text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors" title="Lihat atau setujui status pengelola"><i class="fa-solid fa-circle-check"></i></button>` : ""}
            ${readOnly ? "" : `<button onclick="editBarang('${item.id}')" class="p-2 text-sky-600 hover:bg-sky-50 rounded-lg transition-colors" title="Edit Data">
              <i class="fa-solid fa-pen-to-square"></i>
            </button>
            <button onclick="promptDelete('${deleteType}', '${item.id}', '${item.nama || item.name}')" class="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors" title="Hapus Data">
              <i class="fa-solid fa-trash-can"></i>
            </button>`}
          </td>
        </tr>
      `;
    })
    .join("");
  if (pagination) {
    const firstItem = pageStart + 1;
    const lastItem = Math.min(pageStart + pageSize, filtered.length);
    pagination.innerHTML = `<div class="text-xs text-slate-500">Menampilkan ${firstItem}-${lastItem} dari ${filtered.length} barang</div><div class="flex items-center gap-2"><label class="flex items-center gap-2 text-xs text-slate-500">Baris<select onchange="changeBarangPageSize(this.value)" class="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"><option value="10" ${pageSize === 10 ? "selected" : ""}>10</option><option value="25" ${pageSize === 25 ? "selected" : ""}>25</option><option value="50" ${pageSize === 50 ? "selected" : ""}>50</option></select></label><button type="button" onclick="changeBarangPage(-1)" ${window.appState.barangPage <= 1 ? "disabled" : ""} aria-label="Halaman sebelumnya" class="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"><i class="fa-solid fa-chevron-left"></i></button><span class="min-w-20 text-center text-xs font-semibold text-slate-600">${window.appState.barangPage} / ${pageCount}</span><button type="button" onclick="changeBarangPage(1)" ${window.appState.barangPage >= pageCount ? "disabled" : ""} aria-label="Halaman berikutnya" class="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"><i class="fa-solid fa-chevron-right"></i></button></div>`;
  }
  loadLatestArrivalPhotos(visibleItems);
}

window.changeBarangPage = function (direction) {
  window.appState.barangPage = Math.max(
    1,
    (Number(window.appState.barangPage) || 1) + Number(direction),
  );
  renderBarangTable();
};

window.changeBarangPageSize = function (size) {
  window.appState.barangPageSize = Number(size) || 10;
  window.appState.barangPage = 1;
  renderBarangTable();
};

function getLatestArrival(item) {
  const history = Array.isArray(item?.arrivalHistory)
    ? item.arrivalHistory
    : [];
  return (
    [...history].sort((a, b) =>
      String(b.recordedAt || b.receivedAt || "").localeCompare(
        String(a.recordedAt || a.receivedAt || ""),
      ),
    )[0] || null
  );
}

function getItemReceivedQuantity(item) {
  const arrivals = Array.isArray(item?.arrivalHistory)
    ? item.arrivalHistory
    : [];
  return arrivals.length
    ? arrivals.reduce((sum, arrival) => sum + Number(arrival.quantity || 0), 0)
    : Number(item?.datang || 0);
}

function getInventoryDocumentId(name, unit) {
  const normalized = `${String(name || "")
    .trim()
    .toLocaleLowerCase("id-ID")}::${String(unit || "")
    .trim()
    .toLocaleLowerCase("id-ID")}`;
  let hash = 2166136261;
  for (let index = 0; index < normalized.length; index += 1) {
    hash = Math.imul(hash ^ normalized.charCodeAt(index), 16777619);
  }
  return `stock_${(hash >>> 0).toString(36)}`;
}

function getLowStockInventoryItems(
  items = window.appState.inventoryItems || [],
) {
  return items.filter((item) => {
    const minimum = Number(item.minimumStock || 0);
    return minimum > 0 && Number(item.datang || 0) <= minimum;
  });
}

async function loadLatestArrivalPhotos(items) {
  const photoIds = [
    ...new Set(
      items
        .filter((item) => item.statusAdmin === "ACC")
        .map((item) => getLatestArrival(item)?.photoId)
        .filter(Boolean),
    ),
  ];
  await Promise.all(
    photoIds.map(async (photoId) => {
      try {
        const photoSnapshot = await getDoc(
          doc(db, "barang_arrival_photos", String(photoId)),
        );
        const photoData = photoSnapshot.exists() ? photoSnapshot.data() : null;
        const dataUrl =
          photoData?.dataUrl ||
          photoData?.base64 ||
          photoData?.foto ||
          photoData?.image ||
          "";
        const resolvedDataUrl = dataUrl || (photoData?.driveFileId
          ? await downloadDriveImageDataUrl(photoData.driveFileId)
          : "");
        if (!resolvedDataUrl) return;
        window.appState.arrivalPhotoCache ||= {};
        window.appState.arrivalPhotoCache[photoId] = resolvedDataUrl;
        const parentItem = items.find(
          (item) => getLatestArrival(item)?.photoId === photoId,
        );
        if (parentItem) {
          const legacyImage = parentItem.img;
          const shouldReplaceLegacy = legacyImage && legacyImage !== resolvedDataUrl;
          const updatedParent = {
            ...parentItem,
            ...(shouldReplaceLegacy ? { img: resolvedDataUrl } : {}),
            ...(!parentItem.fotoPenerimaan ? { fotoPenerimaan: resolvedDataUrl } : {}),
            arrivalHistory: parentItem.arrivalHistory.map((arrival) =>
              arrival.photoId === photoId
                ? { ...arrival, photoDataUrl: resolvedDataUrl }
                : arrival,
            ),
          };
          window.appState.barang = window.appState.barang.map((item) =>
            String(item.id) === String(parentItem.id) ? updatedParent : item,
          );
          window.appState.barangOperasional = window.appState.barangOperasional.map((item) =>
            String(item.id) === String(parentItem.id) ? updatedParent : item,
          );
          // Keep the fetched image in memory only. Drive holds the original file;
          // copying a base64 image back into Firestore can exceed the document limit.
        }
        document
          .querySelectorAll(`[data-arrival-photo-id="${CSS.escape(photoId)}"]`)
          .forEach((placeholder) => {
            const image = document.createElement("img");
            image.src = resolvedDataUrl;
            image.alt = "Foto bukti penerimaan";
            image.loading = "lazy";
            image.className =
              "h-10 w-10 rounded-xl border border-slate-200 object-cover";
            image.onerror = () => {
              placeholder.innerHTML = '<i class="fa-solid fa-box"></i>';
              placeholder.className =
                "flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-100 text-slate-400";
            };
            placeholder.replaceWith(image);
          });
      } catch (error) {
        console.warn("Could not load arrival photo from Firestore:", error);
      }
    }),
  );
}

function getAdminArrivalType() {
  return document.getElementById("adminArrivalType")?.value === "operasional"
    ? "operasional"
    : "bahan_baku";
}

function getAdminArrivalItems(type = getAdminArrivalType()) {
  return type === "operasional"
    ? window.appState.barangOperasional
    : window.appState.barang;
}

window.setAdminArrivalType = function (type) {
  if (!["bahan_baku", "operasional"].includes(type)) return;
  const selectedType = document.getElementById("adminArrivalType");
  if (selectedType) selectedType.value = type;
  const isOperational = type === "operasional";
  [
    [document.getElementById("adminArrivalTypeRaw"), !isOperational],
    [document.getElementById("adminArrivalTypeOperational"), isOperational],
  ].forEach(([button, active]) => {
    if (!button) return;
    button.setAttribute("aria-pressed", String(active));
    button.classList.toggle("bg-white", active);
    button.classList.toggle("text-sky-800", active);
    button.classList.toggle("shadow-sm", active);
    button.classList.toggle("text-slate-500", !active);
    button.classList.toggle("hover:text-slate-700", !active);
  });
  updateAdminArrivalTypeBadges();
  adminArrivalFilterKey = "";
  adminArrivalVisibleCount = ADMIN_ARRIVAL_PAGE_SIZE;
  renderAdminArrivalPage();
};

function updateAdminArrivalTypeBadges() {
  const dateFilter = document.getElementById("adminArrivalFilterDate");
  const selectedDate = dateFilter?.value || getLocalDateString();
  const endDate =
    document.getElementById("adminArrivalFilterDateTo")?.value || selectedDate;
  const configs = [
    {
      id: "adminArrivalTypeRawCount",
      items: window.appState.barang,
      loaded: window.appState.barangLoaded,
    },
    {
      id: "adminArrivalTypeOperationalCount",
      items: window.appState.barangOperasional,
      loaded: window.appState.barangOperasionalLoaded,
    },
  ];
  configs.forEach(({ id, items, loaded }) => {
    const badge = document.getElementById(id);
    if (!badge) return;
    badge.textContent = loaded
      ? (items || []).filter(
          (item) =>
            (item.statusAdmin || "Pending") === "Pending" &&
            String(item.tanggal || "") >= selectedDate &&
            String(item.tanggal || "") <= endDate,
        ).length.toLocaleString("id-ID")
      : "…";
  });

  const navCount = document.getElementById("adminArrivalNavCount");
  if (!navCount) return;
  if (!window.appState.barangLoaded || !window.appState.barangOperasionalLoaded) {
    navCount.textContent = "…";
    navCount.setAttribute("aria-label", "Memuat jumlah barang Pending");
    return;
  }
  if (window.appState.barangOperasionalError) {
    navCount.textContent = "!";
    navCount.setAttribute(
      "aria-label",
      "Jumlah barang Pending tidak lengkap karena barang operasional gagal dimuat",
    );
    return;
  }
  const totalPending = [
    ...(window.appState.barang || []),
    ...(window.appState.barangOperasional || []),
  ].filter((item) => (item.statusAdmin || "Pending") === "Pending").length;
  navCount.textContent = totalPending.toLocaleString("id-ID");
  navCount.setAttribute(
    "aria-label",
    `${totalPending.toLocaleString("id-ID")} barang Pending`,
  );
}

function renderAdminArrivalPage() {
  const list = document.getElementById("adminArrivalList");
  if (!list) return;
  const dateFilter = document.getElementById("adminArrivalFilterDate");
  if (dateFilter && !dateFilter.value) dateFilter.value = getLocalDateString();
  updateAdminArrivalTypeBadges();
  const canRecord = canEditOperationalData();
  const count = document.getElementById("adminArrivalCount");
  const type = getAdminArrivalType();
  const typeLabel = type === "operasional" ? "operasional" : "bahan baku";
  const isLoaded =
    type === "operasional"
      ? window.appState.barangOperasionalLoaded
      : window.appState.barangLoaded;
  if (!isLoaded) {
    if (count) count.textContent = `Memuat daftar ${typeLabel}...`;
    list.innerHTML = `<div class="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-400"><i class="fa-solid fa-spinner fa-spin mr-2"></i>Memuat daftar ${typeLabel}...</div>`;
    return;
  }
  if (type === "operasional" && window.appState.barangOperasionalError) {
    if (count) count.textContent = "Data operasional tidak dapat diakses";
    list.innerHTML = `<div class="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900"><p class="font-bold"><i class="fa-solid fa-triangle-exclamation mr-2"></i>Gagal memuat barang operasional</p><p class="mt-2 text-xs leading-relaxed">${escapeHtml(window.appState.barangOperasionalError)}</p></div>`;
    return;
  }

  const selectedDate = dateFilter?.value || getLocalDateString();
  const endDate =
    document.getElementById("adminArrivalFilterDateTo")?.value || selectedDate;
  if (endDate < selectedDate) {
    if (count)
      count.textContent = "Tanggal akhir harus sama atau setelah tanggal awal";
    list.innerHTML = `<div class="rounded-2xl border border-amber-200 bg-amber-50 p-8 text-center text-sm font-semibold text-amber-800">Periksa rentang tanggal yang dipilih.</div>`;
    return;
  }
  const pendingItems = getAdminArrivalItems(type).filter(
    (item) =>
      (item.statusAdmin || "Pending") === "Pending" &&
      String(item.tanggal || "") >= selectedDate &&
      String(item.tanggal || "") <= endDate,
  );

  const query = (document.getElementById("adminArrivalSearch")?.value || "")
    .trim()
    .toLocaleLowerCase("id-ID");
  const filterKey = `${type}|${selectedDate}|${endDate}|${query}`;
  if (adminArrivalFilterKey !== filterKey) {
    adminArrivalFilterKey = filterKey;
    adminArrivalVisibleCount = ADMIN_ARRIVAL_PAGE_SIZE;
  }
  const filteredItems = pendingItems.filter((item) =>
    (item.nama || item.name || "").toLocaleLowerCase("id-ID").includes(query),
  );
  adminArrivalObserver?.disconnect();
  if (count)
    count.textContent = `${filteredItems.length.toLocaleString("id-ID")} barang Pending, ${formatDateID(selectedDate)}${endDate !== selectedDate ? `  –  ${formatDateID(endDate)}` : ""}`;

  if (!filteredItems.length) {
    list.innerHTML = `<div class="rounded-2xl border border-slate-200 bg-white p-8 text-center"><i class="fa-solid fa-box-open text-2xl text-slate-300"></i><p class="mt-3 text-sm font-semibold text-slate-600">${pendingItems.length ? "Barang tidak ditemukan" : "Tidak ada barang Pending pada rentang tanggal ini"}</p><p class="mt-1 text-xs text-slate-400">Pilih tanggal lain untuk melihat barang Pending.</p></div>`;
    return;
  }

  const visibleItems = filteredItems.slice(0, adminArrivalVisibleCount);
  const cards = visibleItems
    .map((item) => {
      const itemId = escapeHtml(item.id);
      const arrivalHistory = Array.isArray(item.arrivalHistory)
        ? [...item.arrivalHistory].sort((a, b) =>
            String(b.recordedAt || b.receivedAt || "").localeCompare(
              String(a.recordedAt || a.receivedAt || ""),
            ),
          )
        : [];
      const latest = arrivalHistory[0];
      const latestDate = latest?.receivedAt
        ? new Date(latest.receivedAt)
        : null;
      const latestLabel =
        latestDate && !Number.isNaN(latestDate.getTime())
          ? latestDate.toLocaleString("id-ID", {
              dateStyle: "medium",
              timeStyle: "short",
            })
          : "Belum ada penerimaan tercatat";
      const latestDetail = latest
        ? `<p class="mt-1 text-[11px] text-slate-500">Terakhir: ${Number(latest.quantity || 0).toLocaleString("id-ID")} ${escapeHtml(item.satuan || "")} | ${escapeHtml(latestLabel)}</p>${latest.photoId ? `<button type="button" onclick="viewAdminArrivalPhoto('${escapeHtml(latest.photoId)}')" class="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700"><i class="fa-regular fa-image"></i>Lihat foto terakhir</button>` : ""}`
        : `<p class="mt-1 text-[11px] text-slate-500">${escapeHtml(latestLabel)}</p>`;
      return `<article class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"><div class="flex items-start justify-between gap-3"><div class="min-w-0"><div class="flex flex-wrap items-center gap-2"><h3 class="font-bold text-slate-800">${escapeHtml(item.nama || item.name || "Barang")}</h3><span class="rounded-full bg-amber-100 px-2 py-1 text-[9px] font-bold text-amber-700">Pending</span></div><p class="mt-1 text-xs text-slate-500">${escapeHtml(item.tipe || "Utama")} | ${escapeHtml(item.satuan || "unit")}</p><p class="mt-3 text-sm font-bold text-slate-700">Total datang: ${getItemReceivedQuantity(item).toLocaleString("id-ID")} ${escapeHtml(item.satuan || "")}</p>${latestDetail}</div><i class="fa-solid fa-boxes-stacked mt-1 text-xl text-sky-600"></i></div>${canRecord ? `<button type="button" onclick="openAdminArrival('${itemId}')" class="mt-4 w-full rounded-xl bg-sky-700 px-4 py-3 text-sm font-bold text-white hover:bg-sky-800"><i class="fa-solid fa-camera mr-2"></i>Catat barang datang</button>` : ""}</article>`;
    })
    .join("");
  const hasMore = visibleItems.length < filteredItems.length;
  list.innerHTML = `${cards}${hasMore ? `<div id="adminArrivalScrollSentinel" class="py-4 text-center text-xs text-slate-400"><i class="fa-solid fa-spinner fa-spin mr-2"></i>Gulir untuk memuat barang berikutnya</div>` : `<p class="py-3 text-center text-[10px] text-slate-400">Semua barang sudah ditampilkan</p>`}`;
  observeAdminArrivalSentinel();
}

window.showAdminPwaTab = function (tab) {
  const panels = {
    dashboard: "adminDashboardPanel",
    "berita-acara": "adminBeritaAcaraPanel",
    poster: "adminPosterPanel",
    arrival: "adminArrivalPanel",
    stock: "adminStockPanel",
    profile: "adminProfilePanel",
    waste: "adminWastePanel",
    master: "adminMasterPanel",
  };
  if (!panels[tab]) return;
  const currentTab = Object.keys(panels).find(
    (key) =>
      document
        .getElementById(
          {
            dashboard: "adminNavDashboard",
            arrival: "adminNavArrival",
            stock: "adminNavStock",
            profile: "adminNavProfile",
          }[key],
        )
        ?.getAttribute("aria-current") === "page",
  );
  const tabChanged = currentTab !== tab;
  Object.entries(panels).forEach(([key, id]) => {
    const panel = document.getElementById(id);
    const isActive = key === tab;
    if (panel) {
      panel.classList.toggle("hidden", !isActive);
      panel.setAttribute("aria-hidden", String(!isActive));
      if (isActive && tabChanged) {
        panel.classList.remove("admin-pwa-panel-enter");
        void panel.offsetWidth;
        panel.classList.add("admin-pwa-panel-enter");
      }
    }
    const button = document.getElementById(
      {
        dashboard: "adminNavDashboard",
        arrival: "adminNavArrival",
        stock: "adminNavStock",
        profile: "adminNavProfile",
      }[key],
    );
    button?.classList.toggle("text-sky-700", key === tab);
    button?.classList.toggle("text-slate-400", key !== tab);
    button?.classList.toggle("bg-sky-50", key === tab);
    if (button) {
      if (isActive) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    }
  });
  const heading = {
    dashboard: ["Dashboard Admin", "Ringkasan logistik MBG"],
    "berita-acara": ["Berita Acara", "Status unggahan sekolah dan Posyandu/B3 dari rekap harian"],
    poster: ["Poster Menu", "Buat dan bagikan poster dari data menu"],
    arrival: ["Penerimaan Barang", "Foto dan catatan barang datang"],
    stock: ["Stok Barang", "Pantau barang yang sudah diterima"],
    profile: ["Profil", `Akun ${getRoleLabel()}`],
    waste: ["Limbah", "Catat dan lihat data limbah"],
    master: ["Master Barang", "Kelola katalog barang"],
  }[tab];
  const title = document.getElementById("adminPwaPageTitle");
  const subtitle = document.getElementById("adminPwaPageSubtitle");
  if (title) title.textContent = heading[0];
  if (subtitle) subtitle.textContent = heading[1];
  if (tab === "stock") renderAdminPwaStock();
  if (tab === "berita-acara") {
    const dateInput = document.getElementById("adminBeritaAcaraDate");
    if (dateInput && !dateInput.value) dateInput.value = getLocalDateString();
    renderAdminBeritaAcaraPanel();
  }
  if (tab === "poster") renderAdminPosterPanel();
  if (tab === "profile") renderAdminPwaProfile();
  window.scrollTo({
    top: 0,
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth",
  });
};

function renderAdminBeritaAcaraSchoolOptions() {
  renderAdminBeritaAcaraPanel();
}

function getAdminBeritaAcaraRecap(dateValue) {
  return (window.appState.pmDailyHistory || []).find((record) => String(record.date || record.id || "") === String(dateValue || "")) || null;
}

function getSchoolDeliveryFileId(record) {
  const directId = String(record?.driveFileId || "").trim();
  if (directId && directId !== "undefined" && directId !== "null") return directId;
  const url = String(record?.driveFileUrl || "").trim();
  if (!url || /(?:undefined|null)/i.test(url)) return "";
  return url.match(/drive\.google\.com\/(?:file\/d\/|thumbnail\?id=)([a-zA-Z0-9_-]+)/i)?.[1] || "";
}

function getAdminBeritaAcaraSnapshotItems(dateValue) {
  const recap = getAdminBeritaAcaraRecap(dateValue);
  return Array.isArray(recap?.pmDetails)
    ? recap.pmDetails.filter((item) => item?.pmId && item?.nama)
    : [];
}

function renderAdminBeritaAcaraPanel() {
  const list = document.getElementById("adminBeritaAcaraList");
  if (!list) return;
  const dateValue = document.getElementById("adminBeritaAcaraDate")?.value || getLocalDateString();
  const totalNode = document.getElementById("adminBeritaAcaraTotal");
  const doneNode = document.getElementById("adminBeritaAcaraDone");
  const pendingNode = document.getElementById("adminBeritaAcaraPending");
  const progressText = document.getElementById("adminBeritaAcaraProgressText");
  const progressBar = document.getElementById("adminBeritaAcaraProgressBar");
  const recap = getAdminBeritaAcaraRecap(dateValue);
  if (!window.appState.pmDailyHistoryLoaded) {
    [totalNode, doneNode, pendingNode].forEach((node) => { if (node) node.textContent = "…"; });
    list.innerHTML = '<div class="animate-pulse rounded-2xl border border-slate-200 bg-white p-5 sm:col-span-2"><div class="h-20 rounded-xl bg-slate-100"></div></div>';
    return;
  }
  if (window.appState.pmDailyHistoryError) {
    [totalNode, doneNode, pendingNode].forEach((node) => { if (node) node.textContent = "—"; });
    list.innerHTML = `<div class="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700 sm:col-span-2">${escapeHtml(window.appState.pmDailyHistoryError)}</div>`;
    return;
  }
  if (!recap) {
    [totalNode, doneNode, pendingNode].forEach((node) => { if (node) node.textContent = "—"; });
    if (progressText) progressText.textContent = `Rekap PM ${formatDateID(dateValue)} belum tersedia.`;
    if (progressBar) progressBar.style.width = "0%";
    list.innerHTML = `<section class="rounded-2xl border border-dashed border-amber-300 bg-amber-50 p-7 text-center sm:col-span-2"><span class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-amber-600"><i class="fa-solid fa-calendar-xmark text-lg"></i></span><h2 class="mt-3 text-sm font-bold text-amber-950">Rekap PM ${escapeHtml(formatDateID(dateValue))} belum tersedia</h2><p class="mx-auto mt-1 max-w-lg text-xs leading-5 text-amber-800">Daftar sekolah dan Posyandu/B3 hanya ditampilkan berdasarkan rekap PM pada tanggal tersebut. Buat atau simpan rekap PM di halaman Penerima Manfaat terlebih dahulu.</p><a href="./pm.html" class="mt-4 inline-flex items-center gap-2 rounded-xl bg-sky-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-sky-800"><i class="fa-solid fa-people-group"></i>Buka Rekap PM</a></section>`;
    return;
  }
  if (!window.appState.schoolDeliveryRecordsLoaded) {
    [totalNode, doneNode, pendingNode].forEach((node) => { if (node) node.textContent = "…"; });
    list.innerHTML = '<div class="animate-pulse rounded-2xl border border-slate-200 bg-white p-5 sm:col-span-2"><div class="h-20 rounded-xl bg-slate-100"></div></div>';
    return;
  }
  if (window.appState.schoolDeliveryRecordsError) {
    [totalNode, doneNode, pendingNode].forEach((node) => { if (node) node.textContent = "—"; });
    list.innerHTML = `<div class="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-xs text-amber-800 sm:col-span-2">${escapeHtml(window.appState.schoolDeliveryRecordsError)} Status upload belum dapat dipastikan.</div>`;
    return;
  }
  const items = getAdminBeritaAcaraSnapshotItems(dateValue);
  const uploadedByPm = new Map((window.appState.schoolDeliveryRecords || []).filter((record) => record.date === dateValue && getSchoolDeliveryFileId(record)).map((record) => [String(record.pmId), record]));
  const completed = items.filter((item) => uploadedByPm.has(String(item.pmId))).length;
  const pending = Math.max(0, items.length - completed);
  const totalPortions = items.reduce((sum, item) => sum + Number(item.totalPenerima || 0) + Number(item.jumlahSampel || 0), 0);
  const completionRate = items.length ? Math.round((completed / items.length) * 100) : 0;
  if (totalNode) totalNode.textContent = items.length.toLocaleString("id-ID");
  if (doneNode) doneNode.textContent = completed.toLocaleString("id-ID");
  if (pendingNode) pendingNode.textContent = pending.toLocaleString("id-ID");
  if (progressText) progressText.textContent = `${completed.toLocaleString("id-ID")} dari ${items.length.toLocaleString("id-ID")} tujuan selesai · ${totalPortions.toLocaleString("id-ID")} total porsi termasuk sampel.`;
  if (progressBar) progressBar.style.width = `${completionRate}%`;
  if (!items.length) {
    list.innerHTML = '<div class="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-7 text-center text-xs text-slate-500 sm:col-span-2">Rekap PM ini tidak memiliki daftar tujuan.</div>';
    return;
  }
  list.innerHTML = items.map((item) => {
    const record = uploadedByPm.get(String(item.pmId));
    const isB3 = String(item.jenis || "").toUpperCase() === "B3";
    const livePM = (window.appState.pms || []).find((pm) => String(pm.id) === String(item.pmId));
    const location = String(item.lokasi || livePM?.lokasi || "Lokasi belum diisi");
    const portions = Number(item.totalPenerima || 0) + Number(item.jumlahSampel || 0);
    const uploadedTime = record?.completedAt ? new Date(record.completedAt) : null;
    const timeLabel = uploadedTime && !Number.isNaN(uploadedTime.getTime()) ? uploadedTime.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }) : "";
    const recordFileId = getSchoolDeliveryFileId(record);
    const coords = livePM ? getPMCoordinates(livePM) : null;
    const mapUrl = coords ? `https://www.google.com/maps?q=${coords.latitude},${coords.longitude}` : "";
    const encodedPmId = encodeURIComponent(String(item.pmId)).replace(/'/g, "%27");
    const encodedFileId = encodeURIComponent(recordFileId).replace(/'/g, "%27");
    const encodedFileName = encodeURIComponent(String(record?.driveFileName || `Berita acara ${item.nama}`)).replace(/'/g, "%27");
    const evidence = `<div class="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3"><span class="inline-flex min-w-0 items-start gap-1.5 text-[10px] leading-relaxed text-slate-500"><i class="fa-solid fa-location-dot mt-0.5 text-sky-600"></i>${escapeHtml(location)}</span>${mapUrl ? `<a href="${mapUrl}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 text-[10px] font-semibold text-sky-700 hover:underline"><i class="fa-solid fa-diamond-turn-right"></i>Buka lokasi</a>` : ""}${record ? `<span class="ml-auto text-[9px] text-slate-500">${escapeHtml(record.completedByName || "Diunggah")}${timeLabel ? ` · ${timeLabel}` : ""}</span>` : ""}</div>`;
    const photoActions = record
      ? `<div class="mt-3 flex flex-wrap gap-2"><button type="button" onclick="openSchoolDeliveryEvidence(decodeURIComponent('${encodedFileId}'), decodeURIComponent('${encodedFileName}'))" class="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-[10px] font-bold text-emerald-800 hover:bg-emerald-50"><i class="fa-regular fa-image"></i>Foto bukti</button><button id="adminBeritaAcaraUpload-${escapeHtml(item.pmId)}" type="button" onclick="chooseAdminBeritaAcaraPhoto(decodeURIComponent('${encodedPmId}'))" class="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[10px] font-bold text-slate-700 hover:bg-slate-50"><i class="fa-solid fa-arrow-rotate-right"></i>Ganti foto</button></div>`
      : `<button id="adminBeritaAcaraUpload-${escapeHtml(item.pmId)}" type="button" onclick="chooseAdminBeritaAcaraPhoto(decodeURIComponent('${encodedPmId}'))" class="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-sky-700 px-3 py-2.5 text-xs font-bold text-white transition hover:bg-sky-800"><i class="fa-solid fa-cloud-arrow-up"></i>Pilih foto berita acara</button>`;
    return `<article class="rounded-2xl border ${record ? "border-emerald-200 bg-emerald-50/40" : "border-amber-200 bg-white"} p-4 shadow-sm"><div class="flex items-start justify-between gap-3"><div class="flex min-w-0 items-start gap-3"><span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${isB3 ? "bg-violet-100 text-violet-700" : "bg-sky-100 text-sky-700"}"><i class="fa-solid ${isB3 ? "fa-house-medical" : "fa-school"}"></i></span><div class="min-w-0"><span class="text-[9px] font-bold uppercase tracking-wider ${isB3 ? "text-violet-700" : "text-sky-700"}">${isB3 ? "Posyandu / B3" : "Sekolah"}</span><h2 class="mt-0.5 break-words text-sm font-bold text-slate-900">${escapeHtml(item.nama)}</h2><p class="mt-1 text-[10px] text-slate-500">${Number(item.totalPenerima || 0).toLocaleString("id-ID")} penerima · ${Number(item.jumlahSampel || 0).toLocaleString("id-ID")} sampel · ${portions.toLocaleString("id-ID")} porsi</p></div></div><span class="shrink-0 rounded-full ${record ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"} px-2.5 py-1.5 text-[10px] font-bold">${record ? "Sudah upload" : "Belum upload"}</span></div>${evidence}${photoActions}</article>`;
  }).join("");
  list.querySelectorAll("article").forEach((card, index) => {
    const item = items[index];
    const status = card.querySelector("span.shrink-0.rounded-full");
    if (!item || !status) return;
    const isUploaded = uploadedByPm.has(String(item.pmId));
    const header = status.parentElement;
    const summary = document.createElement("div");
    summary.className = "flex shrink-0 flex-col items-end gap-2";
    const portions = Number(item.totalPenerima || 0) + Number(item.jumlahSampel || 0);
    const portionBadge = document.createElement("strong");
    portionBadge.className = "rounded-xl bg-sky-100 px-3 py-1.5 text-sm font-extrabold text-sky-800";
    portionBadge.textContent = `${portions.toLocaleString("id-ID")} porsi`;
    status.className = isUploaded
      ? "inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1.5 text-[10px] font-bold text-emerald-800"
      : "inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1.5 text-[10px] font-bold text-amber-800";
    status.textContent = isUploaded ? "✓ Selesai" : "◷ Menunggu berita acara";
    header.replaceChild(summary, status);
    summary.append(portionBadge, status);
    card.className = `rounded-2xl border ${isUploaded ? "border-emerald-200 bg-emerald-50/30" : "border-slate-200 bg-slate-50/80"} p-4 transition hover:border-sky-200 hover:shadow-sm sm:p-5`;
  });
}

window.renderAdminBeritaAcaraPanel = renderAdminBeritaAcaraPanel;

function renderAdminBeritaAcaraDashboardAlert() {
  const panel = document.getElementById("adminDashDeliveryAlert");
  if (!panel) return;
  panel.classList.remove("hidden");
  const today = getLocalDateString();
  if (!window.appState.pmDailyHistoryLoaded) {
    panel.className = "rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5";
    panel.innerHTML = '<div class="flex items-center gap-3"><span class="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-500"><i class="fa-solid fa-spinner fa-spin"></i></span><div><h2 class="text-sm font-bold text-slate-800">Status distribusi hari ini</h2><p class="mt-1 text-xs text-slate-500">Memuat rekap PM dan status berita acara...</p></div></div>';
    return;
  }
  if (window.appState.pmDailyHistoryError) {
    panel.className = "rounded-2xl border border-rose-200 bg-rose-50 p-4 shadow-sm sm:p-5";
    panel.innerHTML = `<div class="flex items-start gap-3"><span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-rose-700"><i class="fa-solid fa-triangle-exclamation"></i></span><div><h2 class="text-sm font-bold text-rose-900">Status distribusi tidak dapat dimuat</h2><p class="mt-1 text-xs text-rose-800">${escapeHtml(window.appState.pmDailyHistoryError)}</p></div></div>`;
    return;
  }
  const recap = getAdminBeritaAcaraRecap(today);
  if (!recap) {
    panel.className = "rounded-2xl border border-amber-200 bg-amber-50 p-4 shadow-sm sm:p-5";
    panel.innerHTML = `<div class="flex flex-wrap items-center justify-between gap-3"><div class="flex items-start gap-3"><span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-amber-700"><i class="fa-solid fa-calendar-xmark"></i></span><div><h2 class="text-sm font-bold text-amber-950">Rekap PM hari ini belum tersedia</h2><p class="mt-1 text-xs text-amber-800">Belum ada daftar tujuan untuk memeriksa unggahan berita acara.</p></div></div><a href="./pm.html" class="rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs font-bold text-amber-900">Buka Rekap PM</a></div>`;
    return;
  }
  if (!window.appState.schoolDeliveryRecordsLoaded) {
    panel.className = "rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5";
    panel.innerHTML = '<div class="flex items-center gap-3"><span class="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-500"><i class="fa-solid fa-spinner fa-spin"></i></span><div><h2 class="text-sm font-bold text-slate-800">Status distribusi sedang dimuat</h2><p class="mt-1 text-xs text-slate-500">Menyiapkan daftar berita acara hari ini...</p></div></div>';
    return;
  }
  if (window.appState.schoolDeliveryRecordsError) {
    panel.className = "rounded-2xl border border-rose-200 bg-rose-50 p-4 shadow-sm sm:p-5";
    panel.innerHTML = `<div class="flex items-start gap-3"><span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-rose-700"><i class="fa-solid fa-triangle-exclamation"></i></span><div><h2 class="text-sm font-bold text-rose-950">Status unggahan berita acara tidak dapat dipastikan</h2><p class="mt-1 text-xs text-rose-800">${escapeHtml(window.appState.schoolDeliveryRecordsError)}</p></div></div>`;
    return;
  }
  const items = getAdminBeritaAcaraSnapshotItems(today);
  const uploads = new Set((window.appState.schoolDeliveryRecords || []).filter((record) => record.date === today && getSchoolDeliveryFileId(record)).map((record) => String(record.pmId)));
  const pending = items.filter((item) => !uploads.has(String(item.pmId)));
  if (!items.length) {
    panel.className = "rounded-2xl border border-slate-200 bg-slate-50 p-4 shadow-sm sm:p-5";
    panel.innerHTML = '<div class="flex items-start gap-3"><span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-slate-500"><i class="fa-solid fa-inbox"></i></span><div><h2 class="text-sm font-bold text-slate-800">Belum ada tujuan di rekap PM hari ini</h2><p class="mt-1 text-xs text-slate-600">Sekolah dan Posyandu/B3 akan muncul setelah rekap harian disimpan.</p></div></div>';
    return;
  }
  if (!pending.length) {
    panel.className = "rounded-2xl border border-emerald-200 bg-emerald-50 p-4 shadow-sm sm:p-5";
    panel.innerHTML = `<div class="flex flex-wrap items-center justify-between gap-3"><div class="flex items-start gap-3"><span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-emerald-700"><i class="fa-solid fa-circle-check"></i></span><div><h2 class="text-sm font-bold text-emerald-950">Semua berita acara distribusi sudah diunggah</h2><p class="mt-1 text-xs text-emerald-800">${items.length.toLocaleString("id-ID")} dari ${items.length.toLocaleString("id-ID")} sekolah dan Posyandu/B3 selesai hari ini.</p></div></div><button type="button" onclick="showAdminPwaTab('berita-acara')" class="rounded-xl border border-emerald-300 bg-white px-3 py-2 text-xs font-bold text-emerald-900">Lihat distribusi</button></div>`;
    return;
  }
  const missingNames = pending.slice(0, 3).map((item) => escapeHtml(item.nama)).join(", ");
  panel.className = "rounded-2xl border border-amber-300 bg-amber-50 p-4 shadow-sm sm:p-5";
  panel.innerHTML = `<div class="flex flex-wrap items-center justify-between gap-3"><div class="flex items-start gap-3"><span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-amber-700"><i class="fa-solid fa-triangle-exclamation"></i></span><div><h2 class="text-sm font-bold text-amber-950">${pending.length.toLocaleString("id-ID")} tujuan belum upload berita acara</h2><p class="mt-1 text-xs text-amber-800">Dari ${items.length.toLocaleString("id-ID")} tujuan rekap hari ini${missingNames ? ` · ${missingNames}${pending.length > 3 ? ` dan ${pending.length - 3} lainnya` : ""}` : ""}.</p></div></div><button type="button" onclick="showAdminPwaTab('berita-acara')" class="rounded-xl bg-amber-700 px-3 py-2 text-xs font-bold text-white hover:bg-amber-800">Lengkapi upload</button></div>`;
}

function formatAdminBeritaAcaraFolderName(dateValue) {
  const date = new Date(`${dateValue}T00:00:00`);
  if (Number.isNaN(date.getTime())) throw new Error("Tanggal berita acara tidak valid.");
  return date.toLocaleDateString("id-ID", { day: "2-digit", month: "long", year: "numeric" });
}

async function findOrCreateAdminBeritaAcaraDateFolder(dateFolderName, accessToken) {
  const escapedName = dateFolderName.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  const params = new URLSearchParams({
    q: `'${ADMIN_BERITA_ACARA_DRIVE_FOLDER_ID}' in parents and name = '${escapedName}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
    pageSize: "10",
    fields: "files(id,name,mimeType,webViewLink,capabilities(canAddChildren))",
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
  });
  const searchResponse = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const searchResult = await searchResponse.json().catch(() => ({}));
  if (searchResponse.status === 401) clearDriveToken();
  if (!searchResponse.ok) throw new Error(searchResult.error?.message || "Folder Google Drive gagal diperiksa.");
  const existingFolder = (searchResult.files || []).find((folder) => folder.mimeType === "application/vnd.google-apps.folder");
  if (existingFolder) {
    if (existingFolder.capabilities?.canAddChildren === false) throw new Error(`Tidak ada izin untuk mengunggah ke folder ${dateFolderName}.`);
    return existingFolder;
  }

  const createResponse = await fetch("https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id,name,mimeType,webViewLink,capabilities(canAddChildren)", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json; charset=UTF-8",
    },
    body: JSON.stringify({
      name: dateFolderName,
      mimeType: "application/vnd.google-apps.folder",
      parents: [ADMIN_BERITA_ACARA_DRIVE_FOLDER_ID],
    }),
  });
  const createdFolder = await createResponse.json().catch(() => ({}));
  if (createResponse.status === 401) clearDriveToken();
  if (!createResponse.ok) throw new Error(createdFolder.error?.message || `Folder ${dateFolderName} gagal dibuat di Google Drive.`);
  return createdFolder;
}

async function findOrCreateDriveChildFolder(parentId, folderName, accessToken) {
  const escapedName = String(folderName).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  const params = new URLSearchParams({
    q: `'${parentId}' in parents and name = '${escapedName}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
    pageSize: "10",
    fields: "files(id,name,mimeType,capabilities(canAddChildren))",
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
  });
  const searchResponse = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const searchResult = await searchResponse.json().catch(() => ({}));
  if (searchResponse.status === 401) clearDriveToken();
  if (!searchResponse.ok) throw new Error(searchResult.error?.message || `Folder ${folderName} gagal diperiksa di Google Drive.`);
  const found = (searchResult.files || []).find((entry) => entry.mimeType === "application/vnd.google-apps.folder");
  if (found) {
    if (found.capabilities?.canAddChildren === false) throw new Error(`Tidak ada izin untuk menambahkan file ke folder ${folderName}.`);
    return found;
  }
  const createResponse = await fetch("https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id,name,mimeType,capabilities(canAddChildren)", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json; charset=UTF-8" },
    body: JSON.stringify({ name: folderName, mimeType: "application/vnd.google-apps.folder", parents: [parentId] }),
  });
  const created = await createResponse.json().catch(() => ({}));
  if (createResponse.status === 401) clearDriveToken();
  if (!createResponse.ok || !created.id) throw new Error(created.error?.message || `Folder ${folderName} gagal dibuat di Google Drive.`);
  return created;
}

function safeDriveItemFileName(value) {
  const safe = String(value || "Barang")
    .normalize("NFKC")
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 140);
  return `${safe || "Barang"}.jpg`;
}

async function uploadArrivalPhotoToDrive(file, item, itemType, date, accessToken, onProgress = () => {}) {
  const category = itemType === "operasional" ? "Operasional" : "Bahan Baku";
  const categoryFolder = await findOrCreateDriveChildFolder(ARRIVAL_PHOTOS_DRIVE_FOLDER_ID, category, accessToken);
  const dateFolder = await findOrCreateDriveChildFolder(categoryFolder.id, formatAdminBeritaAcaraFolderName(date), accessToken);
  const fileName = safeDriveItemFileName(item.nama || item.name);
  const uploaded = await uploadAdminBeritaAcaraPhoto(
    file,
    dateFolder.id,
    fileName,
    accessToken,
    `Foto penerimaan ${category}: ${item.nama || item.name || "Barang"} (${date})`,
    onProgress,
  );
  return {
    driveFileId: String(uploaded.id),
    driveUrl: uploaded.webViewLink || `https://drive.google.com/file/d/${encodeURIComponent(uploaded.id)}/view`,
    driveFolderId: dateFolder.id,
    driveFileName: fileName,
  };
}

async function findAdminBeritaAcaraFile(folderId, fileName, accessToken) {
  const escapedName = fileName.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  const params = new URLSearchParams({
    q: `'${folderId}' in parents and name = '${escapedName}' and trashed = false`,
    pageSize: "10",
    fields: "files(id,name,mimeType,webViewLink)",
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
  });
  const response = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const result = await response.json().catch(() => ({}));
  if (response.status === 401) clearDriveToken();
  if (!response.ok) throw new Error(result.error?.message || "File berita acara yang lama gagal diperiksa.");
  return (result.files || []).find((file) => file.mimeType?.startsWith("image/")) || null;
}

async function uploadAdminBeritaAcaraPhoto(file, folderId, fileName, accessToken, description, onProgress = () => {}) {
  const compressed = await compressArrivalPhoto(file, { maxDimension: 2000, maxBytes: 8 * 1024 * 1024, minQuality: 0.5 });
  const blob = await (await fetch(compressed.dataUrl)).blob();
  const existingFile = await findAdminBeritaAcaraFile(folderId, fileName, accessToken);
  if (existingFile) {
    const result = await uploadDriveBlobWithProgress(
      `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existingFile.id)}?uploadType=media&supportsAllDrives=true&fields=id,name,mimeType,size,webViewLink,modifiedTime`,
      blob,
      accessToken,
      "image/jpeg",
      "PATCH",
      onProgress,
    ).catch((error) => { throw new Error(error.message || "Foto berita acara gagal menggantikan foto lama."); });
    const fileId = String(result.id || existingFile.id || "");
    if (!fileId) throw new Error("Google Drive tidak mengembalikan ID foto berita acara.");
    return {
      ...result,
      id: fileId,
      webViewLink: result.webViewLink || existingFile.webViewLink || `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view`,
    };
  }
  const uploaded = await uploadSppPhotoToDrive({ dataUrl: compressed.dataUrl, name: fileName }, accessToken, {
    folderId,
    name: fileName,
    description,
    onUploadProgress: onProgress,
  });
  const fileId = String(uploaded?.id || uploaded?.driveFileId || "");
  if (!fileId || fileId === "undefined" || fileId === "null") throw new Error("Google Drive tidak mengembalikan ID foto berita acara.");
  return {
    ...uploaded,
    id: fileId,
    webViewLink: uploaded.webViewLink || uploaded.driveUrl || `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view`,
  };
}

window.prepareAdminBeritaAcaraPhoto = function (event) {
  const file = event?.target?.files?.[0];
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    event.target.value = "";
    return showToast("Pilih file foto untuk berita acara", "error");
  }
  if (window.appState.adminBeritaAcaraPreviewUrl) URL.revokeObjectURL(window.appState.adminBeritaAcaraPreviewUrl);
  const previewUrl = URL.createObjectURL(file);
  window.appState.adminBeritaAcaraPreviewUrl = previewUrl;
  const schoolId = document.getElementById("adminBeritaAcaraSchool")?.value || "";
  const dateValue = document.getElementById("adminBeritaAcaraDate")?.value || "";
  const item = getAdminBeritaAcaraSnapshotItems(dateValue).find((pm) => String(pm.pmId) === schoolId);
  document.getElementById("adminBeritaAcaraPreviewTitle").textContent = item?.nama || "Pratinjau berita acara";
  document.getElementById("adminBeritaAcaraPreviewImage").src = previewUrl;
  document.getElementById("adminBeritaAcaraPreviewFileName").textContent = `${file.name} · ${(file.size / (1024 * 1024)).toFixed(2)} MB`;
  document.getElementById("adminBeritaAcaraUploadProgress")?.classList.add("hidden");
  const uploadButton = document.getElementById("adminBeritaAcaraConfirmUpload");
  if (uploadButton) uploadButton.disabled = false;
  const modal = document.getElementById("adminBeritaAcaraPreviewModal");
  modal?.classList.remove("hidden");
  modal?.classList.add("flex");
};

window.closeAdminBeritaAcaraPreview = function () {
  if (window.appState.adminBeritaAcaraUploadInProgress) return;
  const modal = document.getElementById("adminBeritaAcaraPreviewModal");
  modal?.classList.add("hidden");
  modal?.classList.remove("flex");
  if (window.appState.adminBeritaAcaraPreviewUrl) URL.revokeObjectURL(window.appState.adminBeritaAcaraPreviewUrl);
  window.appState.adminBeritaAcaraPreviewUrl = null;
  const image = document.getElementById("adminBeritaAcaraPreviewImage");
  image?.removeAttribute("src");
  const input = document.getElementById("adminBeritaAcaraPhoto");
  if (input) input.value = "";
};

function setAdminBeritaAcaraUploadProgress(percent, message) {
  const wrapper = document.getElementById("adminBeritaAcaraUploadProgress");
  const bar = document.getElementById("adminBeritaAcaraUploadProgressBar");
  const label = document.getElementById("adminBeritaAcaraUploadProgressText");
  const value = document.getElementById("adminBeritaAcaraUploadProgressValue");
  wrapper?.classList.remove("hidden");
  const safePercent = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
  window.appState.adminBeritaAcaraUploadPercent = safePercent;
  bar?.classList.remove("bg-rose-500");
  bar?.classList.add("bg-sky-600");
  if (bar) bar.style.width = `${safePercent}%`;
  if (label) label.textContent = message;
  if (value) value.textContent = `${safePercent}%`;
}

window.closeAdminBeritaAcaraSuccess = function () {
  const modal = document.getElementById("adminBeritaAcaraSuccessModal");
  modal?.classList.add("hidden");
  modal?.classList.remove("flex");
};

window.submitAdminBeritaAcara = async function (event) {
  event?.preventDefault?.();
  if (!canEditOperationalData()) return showToast("Role Anda tidak dapat mengunggah berita acara", "error");
  const schoolId = document.getElementById("adminBeritaAcaraSchool")?.value || "";
  const dateValue = document.getElementById("adminBeritaAcaraDate")?.value || "";
  const file = document.getElementById("adminBeritaAcaraPhoto")?.files?.[0];
  const school = (window.appState.pms || []).find((pm) => String(pm.id) === schoolId);
  const snapshotSchool = getAdminBeritaAcaraSnapshotItems(dateValue).find((pm) => String(pm.pmId) === schoolId);
  if (!snapshotSchool) return showToast("Tujuan ini tidak ada pada rekap PM untuk tanggal yang dipilih", "error");
  if (!dateValue || !file || !file.type.startsWith("image/")) return showToast("Pilih foto berita acara", "error");
  const submitButton = document.getElementById("adminBeritaAcaraConfirmUpload");
  const schoolName = String(snapshotSchool.nama || school?.nama || "Tujuan PM");
  window.appState.adminBeritaAcaraUploadInProgress = true;
  setButtonLoading(submitButton, true, "Mengunggah foto...");
  setAdminBeritaAcaraUploadProgress(5, "Menyiapkan foto untuk diunggah...");
  try {
    const accessToken = window.appState.driveAccessToken || await authorizeGoogleDrive();
    setAdminBeritaAcaraUploadProgress(15, "Memeriksa akses Google Drive...");
    await verifySppDriveFolder(accessToken, ADMIN_BERITA_ACARA_DRIVE_FOLDER_ID);
    const folderName = formatAdminBeritaAcaraFolderName(dateValue);
    setAdminBeritaAcaraUploadProgress(28, `Mencari atau membuat folder ${folderName}...`);
    const dateFolder = await findOrCreateAdminBeritaAcaraDateFolder(folderName, accessToken);
    const safeSchoolName = schoolName
      .trim()
      .replace(/[\\/:*?"<>|]/g, "-")
      .replace(/\s+/g, " ");
    const fileName = `${safeSchoolName}.jpg`;
    setAdminBeritaAcaraUploadProgress(38, `Mengunggah ${fileName}...`);
    const uploaded = await uploadAdminBeritaAcaraPhoto(
      file,
      dateFolder.id,
      fileName,
      accessToken,
      `Foto berita acara ${schoolName}, ${folderName}`,
      (uploadPercent) => setAdminBeritaAcaraUploadProgress(38 + Math.round(uploadPercent * 0.52), `Mengunggah foto... ${uploadPercent}%`),
    );
    const uploadedFileId = String(uploaded?.id || uploaded?.driveFileId || "");
    if (!uploadedFileId || uploadedFileId === "undefined" || uploadedFileId === "null") {
      throw new Error("Foto tidak mendapat ID file dari Google Drive. Status belum ditandai selesai.");
    }
    const fileUrl = uploaded.webViewLink || uploaded.driveUrl || `https://drive.google.com/file/d/${encodeURIComponent(uploadedFileId)}/view`;
    const assignedDriver = getPMDriverProfiles().find((driver) =>
      normalizeAccountEmail(driver.email || driver.id) === normalizeAccountEmail(school?.driverId || school?.driverEmail || "") ||
      (school?.driver && String(driver.name || "").trim().toLowerCase() === String(school.driver).trim().toLowerCase()) ||
      (school?.platNomor && String(driver.platNomor || "").trim().toUpperCase() === String(school.platNomor).trim().toUpperCase())
    );
    const actor = auditActor();
    const deliveryRecordId = `${dateValue}__${encodeURIComponent(schoolId)}`;
    const deliveryRecord = {
      date: dateValue,
      pmId: schoolId,
      pmName: schoolName,
      jenis: String(snapshotSchool.jenis || school?.jenis || "PM"),
      totalPenerima: Number(snapshotSchool.totalPenerima || 0),
      driverId: assignedDriver ? normalizeAccountEmail(assignedDriver.email || assignedDriver.id) : "",
      driverName: String(assignedDriver?.name || school.driver || ""),
      driveFileId: uploadedFileId,
      driveFileName: fileName,
      driveFileUrl: fileUrl,
      completedAt: new Date().toISOString(),
      completedByEmail: actor.email,
      completedByName: actor.name,
    };
    setAdminBeritaAcaraUploadProgress(94, "Foto berhasil diunggah. Menyimpan status distribusi...");
    await setDoc(doc(db, "school_delivery_records", deliveryRecordId), deliveryRecord);
    const existingRecordIndex = (window.appState.schoolDeliveryRecords || []).findIndex((record) => record.id === deliveryRecordId);
    if (existingRecordIndex >= 0) window.appState.schoolDeliveryRecords[existingRecordIndex] = { id: deliveryRecordId, ...deliveryRecord };
    else (window.appState.schoolDeliveryRecords ||= []).push({ id: deliveryRecordId, ...deliveryRecord });
    window.appState.schoolDeliveryRecordsLoaded = true;
    setAdminBeritaAcaraUploadProgress(100, "Upload selesai.");
    document.getElementById("adminBeritaAcaraPhoto").value = "";
    renderAdminBeritaAcaraPanel();
    renderAdminBeritaAcaraDashboardAlert();
    window.appState.adminBeritaAcaraUploadInProgress = false;
    window.closeAdminBeritaAcaraPreview();
    document.getElementById("adminBeritaAcaraSuccessTitle").textContent = "Berita acara berhasil diunggah";
    document.getElementById("adminBeritaAcaraSuccessSchool").textContent = schoolName;
    document.getElementById("adminBeritaAcaraSuccessDate").textContent = formatDateID(dateValue);
    document.getElementById("adminBeritaAcaraSuccessDriveLink").href = fileUrl;
    const successModal = document.getElementById("adminBeritaAcaraSuccessModal");
    successModal?.classList.remove("hidden");
    successModal?.classList.add("flex");
  } catch (error) {
    setAdminBeritaAcaraUploadProgress(Math.min(95, Number(window.appState.adminBeritaAcaraUploadPercent) || 5), error.message || "Foto berita acara gagal diunggah. Coba lagi.");
    document.getElementById("adminBeritaAcaraUploadProgressBar")?.classList.replace("bg-sky-600", "bg-rose-500");
    showDriveApiError(error);
  } finally {
    window.appState.adminBeritaAcaraUploadInProgress = false;
    setButtonLoading(submitButton, false);
  }
};

window.chooseAdminBeritaAcaraPhoto = function (pmId) {
  if (!canEditOperationalData()) return showToast("Role Anda tidak dapat mengunggah berita acara", "error");
  const dateValue = document.getElementById("adminBeritaAcaraDate")?.value || "";
  const item = getAdminBeritaAcaraSnapshotItems(dateValue).find((pm) => String(pm.pmId) === String(pmId));
  if (!item) return showToast("Tujuan tidak ditemukan pada rekap tanggal tersebut", "error");
  const schoolField = document.getElementById("adminBeritaAcaraSchool");
  const photoInput = document.getElementById("adminBeritaAcaraPhoto");
  if (!schoolField || !photoInput) return;
  schoolField.value = String(item.pmId);
  photoInput.value = "";
  photoInput.click();
};

window.renderAdminPosterPanel = function () {
  const list = document.getElementById("adminPosterMenuList");
  if (!list) return;
  if (!window.appState.menusLoaded) {
    list.innerHTML = '<div class="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500"><i class="fa-solid fa-spinner fa-spin mr-2"></i>Memuat menu...</div>';
    return;
  }
  const query = String(document.getElementById("adminPosterSearch")?.value || "").trim().toLocaleLowerCase("id-ID");
  const menus = [...(window.appState.menus || [])]
    .filter((menu) => `${menu.namaMenu || ""} ${menu.tanggal || ""}`.toLocaleLowerCase("id-ID").includes(query))
    .sort((a, b) => String(b.tanggal || "").localeCompare(String(a.tanggal || "")) || String(a.namaMenu || "").localeCompare(String(b.namaMenu || ""), "id"));
  const pageSize = 8;
  const pageCount = Math.max(1, Math.ceil(menus.length / pageSize));
  window.adminPosterPage = Math.min(pageCount, Math.max(1, Number(window.adminPosterPage || 1)));
  if (!menus.length) {
    list.innerHTML = `<div class="rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-10 text-center"><span class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-50 text-violet-500"><i class="fa-solid fa-image text-lg"></i></span><p class="mt-3 text-sm font-semibold text-slate-700">${query ? "Menu tidak ditemukan" : "Belum ada menu tersimpan"}</p><p class="mt-1 text-xs text-slate-500">${query ? "Coba kata kunci atau tanggal lain." : "Menu yang tersimpan akan muncul di sini untuk dibuat posternya."}</p></div>`;
    return;
  }
  const pageStart = (window.adminPosterPage - 1) * pageSize;
  const visibleMenus = menus.slice(pageStart, pageStart + pageSize);
  list.innerHTML = `<div class="mb-2 flex items-center justify-between gap-3"><h2 class="text-sm font-bold text-slate-800">Menu tersimpan</h2><span class="rounded-full bg-violet-50 px-2.5 py-1 text-[11px] font-semibold text-violet-700">${menus.length.toLocaleString("id-ID")} menu</span></div>${visibleMenus.map((menu) => {
    const snapshot = getMenuPMSnapshot(menu.tanggal).record;
    const totalPM = Number(menu.totalPenerima ?? snapshot?.totalPenerima ?? 0);
    const totalSample = Number(menu.totalSampel ?? snapshot?.totalSampel ?? 0);
    const menuId = escapeHtml(menu.id);
    const photoTile = (key, label, portion, fallback = "") => {
      const photo = menu[key] || fallback;
      const safeLabel = escapeHtml(label);
      return `<article class="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-50"><button type="button" onclick="${photo ? `openMenuDetail('${menuId}','${portion}')` : `openAdminPosterPhotoPicker('${menuId}','${portion}')`}" class="group relative flex h-36 w-full items-center justify-center overflow-hidden bg-slate-100 sm:h-40" aria-label="${photo ? `Lihat foto ${safeLabel}` : `Tambah foto ${safeLabel}`}">${photo ? `<img src="${escapeHtml(photo)}" alt="Foto ${safeLabel} ${escapeHtml(menu.namaMenu || "menu")}" loading="lazy" class="h-full w-full object-cover transition duration-200 group-hover:scale-[1.02]"/><span class="absolute bottom-2 right-2 rounded-lg bg-slate-950/70 px-2.5 py-1.5 text-[10px] font-bold text-white"><i class="fa-solid fa-magnifying-glass-plus mr-1"></i>Lihat foto</span>` : `<span class="flex flex-col items-center gap-2 text-slate-400"><i class="fa-solid fa-cloud-arrow-up text-xl"></i><span class="text-[11px] font-semibold">Tambah foto</span></span>`}</button><div class="flex items-center justify-between gap-2 border-t border-slate-200 px-3 py-2"><span class="text-xs font-bold text-slate-700">Porsi ${safeLabel}</span><button type="button" onclick="openAdminPosterPhotoPicker('${menuId}','${portion}')" class="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-violet-200 bg-white px-2.5 text-[10px] font-bold text-violet-700 hover:bg-violet-50"><i class="fa-solid fa-pen"></i>${photo ? "Ganti" : "Unggah"}</button><input class="hidden" type="file" accept="image/jpeg,image/png,image/webp" data-admin-poster-menu="${menuId}" data-admin-poster-portion="${portion}" onchange="handleAdminPosterPhotoChange(this)"/></div></article>`;
    };
    return `<article class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div class="flex min-w-0 items-start gap-3"><span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-700"><i class="fa-solid fa-utensils"></i></span><div class="min-w-0"><h3 class="line-clamp-2 text-sm font-bold text-slate-900">${escapeHtml(menu.namaMenu || "Menu harian")}</h3><p class="mt-1 text-xs text-slate-500">${escapeHtml(formatDateID(menu.tanggal || ""))}</p><p class="mt-1 text-[11px] text-slate-600">PM ${totalPM.toLocaleString("id-ID")} | Sampel ${totalSample.toLocaleString("id-ID")} | Porsi besar ${Number(menu.porsiBesar || 0).toLocaleString("id-ID")} | kecil ${Number(menu.porsiKecil || 0).toLocaleString("id-ID")}</p></div></div><button type="button" onclick="openMenuSharePreview('${menuId}')" class="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-violet-700 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-violet-800"><i class="fa-solid fa-image"></i>Buat poster</button></div><div class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">${photoTile("fotoPorsiBesar", "besar", "besar", menu.fotoMenu || "")}${photoTile("fotoPorsiKecil", "kecil", "kecil")}</div></article>`;
  }).join("")}<div class="mt-4 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between"><p class="text-center text-xs text-slate-500 sm:text-left">Menampilkan ${pageStart + 1}-${Math.min(pageStart + pageSize, menus.length)} dari ${menus.length.toLocaleString("id-ID")} menu</p><div class="flex items-center justify-center gap-2"><button type="button" onclick="changeAdminPosterPage(-1)" ${window.adminPosterPage <= 1 ? "disabled" : ""} class="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"><i class="fa-solid fa-chevron-left"></i><span>Sebelumnya</span></button><span class="min-w-16 text-center text-xs font-bold text-slate-700">${window.adminPosterPage} / ${pageCount}</span><button type="button" onclick="changeAdminPosterPage(1)" ${window.adminPosterPage >= pageCount ? "disabled" : ""} class="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"><span>Berikutnya</span><i class="fa-solid fa-chevron-right"></i></button></div></div>`;
};

window.openAdminPosterPhotoPicker = function (menuId, portion) {
  const input = [...document.querySelectorAll("input[data-admin-poster-menu]")].find((item) =>
    item.dataset.adminPosterMenu === String(menuId) && item.dataset.adminPosterPortion === String(portion),
  );
  if (!input) return showToast("Kontrol foto menu tidak ditemukan. Muat ulang halaman lalu coba lagi.", "error");
  input.click();
};

window.handleAdminPosterPhotoChange = async function (input) {
  const file = input?.files?.[0];
  if (!file) return;
  const menuId = String(input.dataset.adminPosterMenu || "");
  const portion = String(input.dataset.adminPosterPortion || "");
  const photoKey = portion === "besar" ? "fotoPorsiBesar" : portion === "kecil" ? "fotoPorsiKecil" : "";
  const menu = (window.appState.menus || []).find((item) => String(item.id) === menuId);
  if (!menu || !photoKey) {
    input.value = "";
    return showToast("Data menu atau jenis porsi tidak ditemukan.", "error");
  }
  if (!/^image\/(?:jpeg|png|webp)$/i.test(file.type)) {
    input.value = "";
    return showToast("Pilih foto JPG, PNG, atau WebP.", "error");
  }
  if (file.size > 20 * 1024 * 1024) {
    input.value = "";
    return showToast("Ukuran foto maksimal 20 MB.", "error");
  }
  const button = input.closest("article")?.querySelector("button:last-of-type");
  const previousLabel = button?.innerHTML || "";
  if (button) {
    button.disabled = true;
    button.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>Mengunggah';
  }
  let uploadedFileId = "";
  const oldFileId = String(menu[`${photoKey}DriveFileId`] || "");
  try {
    const compressed = await compressArrivalPhoto(file, { maxDimension: 1800, maxBytes: 2 * 1024 * 1024, minQuality: 0.48 });
    const accessToken = window.appState.driveAccessToken || await authorizeGoogleDrive();
    await verifySppDriveFolder(accessToken, MENU_PORTION_DRIVE_FOLDER_ID);
    const portionLabel = portion === "besar" ? "Besar" : "Kecil";
    const uploaded = await saveMenuPortionPhotoToDrive(
      compressed.dataUrl,
      oldFileId,
      accessToken,
      menu.namaMenu,
      menu.tanggal,
      portionLabel,
    );
    if (!uploaded?.driveFileId) throw new Error("Google Drive tidak mengembalikan foto yang diunggah.");
    uploadedFileId = uploaded.driveFileId;
    const patch = {
      [photoKey]: uploaded.imageUrl,
      [`${photoKey}SizeBytes`]: uploaded.size || compressed.sizeBytes,
      [`${photoKey}DriveFileId`]: uploaded.driveFileId,
      [`${photoKey}DriveUrl`]: uploaded.driveUrl,
      [`${photoKey}DriveFolderId`]: uploaded.driveFolderId,
      [`${photoKey}DriveMimeType`]: uploaded.mimeType,
      updatedAt: new Date().toISOString(),
      updatedBy: window.appState.user?.email || "",
    };
    await setDoc(doc(db, "menus", menuId), patch, { merge: true });
    Object.assign(menu, patch);
    if (oldFileId && oldFileId !== uploaded.driveFileId) {
      const failedCleanup = await trashSppDriveFiles([oldFileId], accessToken);
      if (failedCleanup.length) console.warn("Foto lama masih tersimpan di Google Drive:", failedCleanup);
    }
    window.renderAdminPosterPanel();
    renderMenuTable();
    showToast(`Foto porsi ${portionLabel.toLowerCase()} berhasil disimpan.`, "success");
  } catch (error) {
    if (uploadedFileId && window.appState.driveAccessToken) {
      await trashSppDriveFiles([uploadedFileId], window.appState.driveAccessToken);
    }
    console.error("Gagal menyimpan foto menu dari admin:", error);
    showToast(error?.message || "Foto menu gagal disimpan.", "error");
  } finally {
    if (button) {
      button.disabled = false;
      button.innerHTML = previousLabel;
    }
    input.value = "";
  }
};

window.changeAdminPosterPage = function (delta) {
  window.adminPosterPage = Math.max(1, Number(window.adminPosterPage || 1) + Number(delta || 0));
  window.renderAdminPosterPanel();
};

function renderAdminPwaDashboard() {
  if (!document.getElementById("adminDashboardPanel")) return;
  renderAdminBeritaAcaraSchoolOptions();
  renderAdminBeritaAcaraDashboardAlert();
  const periodStart = String(window.appState.attendanceConfig?.periodStart || "");
  const periodEnd = String(window.appState.attendanceConfig?.periodEnd || "");
  const periodRange = document.getElementById("adminPwaPeriodRange");
  const periodStatus = document.getElementById("adminPwaPeriodStatus");
  if (periodRange) periodRange.textContent = periodStart && periodEnd
    ? `${formatDateID(periodStart)} – ${formatDateID(periodEnd)}`
    : "Periode belum diatur";
  if (periodStatus) periodStatus.textContent = periodStart && periodEnd
    ? "Periode rekap absensi aktif"
    : "Admin dapat mengatur periode rekap dari Dashboard utama.";
  const activePms = (window.appState.pms || []).filter(
    (pm) => (pm.status || "Aktif") === "Aktif",
  );
  const bigPortions = activePms.reduce(
    (total, pm) => total + getPorsiBesarPM(pm),
    0,
  );
  const smallPortions = activePms.reduce((total, pm) => {
    if (pm.jenis === "SD") return total + Number(pm.kelas13 || 0);
    if (pm.jenis === "B3") return total + Number(pm.balita || 0);
    if (pm.jenis === "TK") return total + Number(pm.target || 0);
    return total;
  }, 0);
  const samplePortions = activePms.reduce(
    (total, pm) => total + getPorsiSampelPM(pm),
    0,
  );
  [
    ["adminDashBigPortions", bigPortions],
    ["adminDashSmallPortions", smallPortions],
    ["adminDashSamplePortions", samplePortions],
  ].forEach(([id, value]) => {
    const element = document.getElementById(id);
    if (element) {
      element.textContent = window.appState.pmsLoaded
        ? Number(value).toLocaleString("id-ID")
        : "…";
    }
  });
  const fields = [
    "adminDashTotalBarang",
    "adminDashPending",
    "adminDashArrivalsToday",
    "adminDashStockAvailable",
    "adminDashLowStock",
  ];
  if (!window.appState.barangLoaded) {
    fields.forEach((id) => {
      const element = document.getElementById(id);
      if (element)
        element.innerHTML =
          '<i class="fa-solid fa-spinner fa-spin text-base"></i>';
    });
    return;
  }
  const items = window.appState.barang;
  const today = getLocalDateString();
  const arrivals = items.flatMap((item) =>
    (Array.isArray(item.arrivalHistory) ? item.arrivalHistory : []).map(
      (entry) => ({ item, entry }),
    ),
  );
  const inventoryItems = window.appState.inventoryItems || [];
  const lowStockItems = getLowStockInventoryItems(inventoryItems);
  const values = {
    adminDashTotalBarang: items.length,
    adminDashPending: items.filter(
      (item) => (item.statusAdmin || "Pending") === "Pending",
    ).length,
    adminDashArrivalsToday: arrivals.filter(
      ({ entry }) => String(entry.receivedDate || "") === today,
    ).length,
    adminDashStockAvailable: inventoryItems.filter(
      (item) => Number(item.datang || 0) > 0,
    ).length,
    adminDashLowStock: lowStockItems.length,
  };
  Object.entries(values).forEach(([id, value]) => {
    const element = document.getElementById(id);
    if (element) element.textContent = value.toLocaleString("id-ID");
  });
  const recent = document.getElementById("adminDashRecent");
  const lowStockPanel = document.getElementById("adminDashLowStockList");
  if (lowStockPanel) {
    lowStockPanel.innerHTML = lowStockItems.length
      ? lowStockItems
          .slice(0, 5)
          .map(
            (item) =>
              `<div class="flex items-center justify-between gap-2 border-b border-amber-100 py-2 last:border-0"><span class="min-w-0 truncate text-xs font-semibold text-slate-700">${escapeHtml(item.nama || item.name || "Barang")}</span><span class="shrink-0 text-[10px] font-bold text-amber-700">${Number(item.datang || 0).toLocaleString("id-ID")} / ${Number(item.minimumStock || 0).toLocaleString("id-ID")} ${escapeHtml(item.satuan || "")}</span></div>`,
          )
          .join("")
      : '<p class="py-3 text-center text-xs text-emerald-700">Tidak ada stok di bawah batas minimum.</p>';
  }
  if (!recent) return;
  const latest = arrivals
    .sort((a, b) =>
      String(b.entry.recordedAt || b.entry.receivedAt || "").localeCompare(
        String(a.entry.recordedAt || a.entry.receivedAt || ""),
      ),
    )
    .slice(0, 5);
  recent.innerHTML = latest.length
    ? latest
        .map(({ item, entry }) => {
          const when = entry.receivedAt ? new Date(entry.receivedAt) : null;
          const timeText =
            when && !Number.isNaN(when.getTime())
              ? when.toLocaleString("id-ID", {
                  dateStyle: "medium",
                  timeStyle: "short",
                })
              : "Waktu tidak tersedia";
          return `<article class="flex items-center justify-between gap-3 border-b border-slate-100 py-3 last:border-0"><div class="min-w-0"><p class="truncate text-xs font-bold text-slate-700">${escapeHtml(item.nama || item.name || "Barang")}</p><p class="mt-1 text-[10px] text-slate-400">${escapeHtml(timeText)}</p></div><span class="shrink-0 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[10px] font-bold text-emerald-700">+${Number(entry.quantity || 0).toLocaleString("id-ID")} ${escapeHtml(item.satuan || "")}</span></article>`;
        })
        .join("")
    : '<p class="py-5 text-center text-xs text-slate-400">Belum ada riwayat penerimaan barang.</p>';
}

window.renderAdminPwaStock = function () {
  const list = document.getElementById("adminPwaStockList");
  if (!list) return;
  if (!window.appState.inventoryLoaded) {
    list.innerHTML =
      '<div class="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-sky-700"><i class="fa-solid fa-spinner fa-spin mr-2"></i>Memuat stok...</div>';
    return;
  }
  const query = (document.getElementById("adminPwaStockSearch")?.value || "")
    .trim()
    .toLocaleLowerCase("id-ID");
  const items = [...window.appState.inventoryItems]
    .filter((item) =>
      (item.nama || item.name || "").toLocaleLowerCase("id-ID").includes(query),
    )
    .sort((a, b) =>
      String(a.nama || a.name || "").localeCompare(
        String(b.nama || b.name || ""),
        "id",
      ),
    );
  list.innerHTML = items.length
    ? items
        .map((item) => {
          const stock = Number(item.datang || 0);
          const minimum = Number(item.minimumStock || 0);
          const low = minimum > 0 && stock <= minimum;
          const state = low
            ? "Perlu restok"
            : stock > 0
              ? "Tersedia"
              : "Kosong";
          const color = low
            ? "bg-amber-50 text-amber-700"
            : stock > 0
              ? "bg-emerald-50 text-emerald-700"
              : "bg-rose-50 text-rose-700";
          return `<article class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div class="flex items-center justify-between gap-3"><div class="min-w-0"><h3 class="truncate text-sm font-bold text-slate-800">${escapeHtml(item.nama || item.name || "Barang")}</h3><p class="mt-1 text-[11px] text-slate-500">${escapeHtml(item.tipe || "Umum")}  -  Kebutuhan ${Number(item.kebutuhan || 0).toLocaleString("id-ID")} ${escapeHtml(item.satuan || "")}</p></div><div class="shrink-0 text-right"><strong class="block text-sm text-slate-800">${stock.toLocaleString("id-ID")} ${escapeHtml(item.satuan || "")}</strong><span class="mt-1 inline-flex rounded-full px-2 py-1 text-[9px] font-bold ${color}">${state}</span></div></div><button type="button" onclick="openStockUpdate(decodeURIComponent('${encodeURIComponent(String(item.id))}'))" class="mt-3 w-full rounded-xl bg-sky-50 px-3 py-2.5 text-xs font-bold text-sky-700 hover:bg-sky-100"><i class="fa-solid fa-pen-to-square mr-1"></i>Update Stok</button></article>`;
        })
        .join("")
    : '<div class="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-400">Barang tidak ditemukan.</div>';
};

window.renderAdminPwaStock = function () {
  const list = document.getElementById("adminPwaStockList");
  if (!list) return;
  if (!window.appState.inventoryLoaded) {
    list.innerHTML =
      '<div class="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-sky-700"><i class="fa-solid fa-spinner fa-spin mr-2"></i>Memuat stok...</div>';
    return;
  }
  const query = (document.getElementById("adminPwaStockSearch")?.value || "")
    .trim()
    .toLocaleLowerCase("id-ID");
  const items = [...window.appState.inventoryItems]
    .filter((item) =>
      (item.nama || item.name || "").toLocaleLowerCase("id-ID").includes(query),
    )
    .sort((a, b) =>
      String(a.nama || a.name || "").localeCompare(
        String(b.nama || b.name || ""),
        "id",
      ),
    );
  list.innerHTML = items.length
    ? items
        .map((item) => {
          const stock = Number(item.datang || 0);
          const minimum = Number(item.minimumStock || 0);
          const low = minimum > 0 && stock <= minimum;
          const state = low
            ? "Perlu restok"
            : stock > 0
              ? "Tersedia"
              : "Kosong";
          const color = low
            ? "bg-amber-50 text-amber-700"
            : stock > 0
              ? "bg-emerald-50 text-emerald-700"
              : "bg-rose-50 text-rose-700";
          const safeId = encodeURIComponent(String(item.id));
          return `<article class="rounded-2xl border ${low ? "border-amber-300" : "border-slate-200"} bg-white p-4 shadow-sm"><div class="flex items-center justify-between gap-3"><div class="min-w-0"><h3 class="truncate text-sm font-bold text-slate-800">${escapeHtml(item.nama || item.name || "Barang")}</h3><p class="mt-1 text-[11px] text-slate-500">${escapeHtml(item.tipe || "Umum")} - ${escapeHtml(item.satuan || "unit")}</p>${minimum > 0 ? `<p class="mt-1 text-[10px] ${low ? "font-semibold text-amber-700" : "text-slate-400"}">Batas minimum ${minimum.toLocaleString("id-ID")} ${escapeHtml(item.satuan || "")}</p>` : ""}</div><div class="shrink-0 text-right"><strong class="block text-sm text-slate-800">${stock.toLocaleString("id-ID")} ${escapeHtml(item.satuan || "")}</strong><span class="mt-1 inline-flex rounded-full px-2 py-1 text-[9px] font-bold ${color}">${state}</span></div></div><button type="button" onclick="openStockUpdate(decodeURIComponent('${safeId}'))" class="mt-3 w-full rounded-xl bg-sky-50 px-3 py-2.5 text-xs font-bold text-sky-700 hover:bg-sky-100"><i class="fa-solid fa-pen-to-square mr-1"></i>Update Stok</button><button type="button" onclick="openStocktake(decodeURIComponent('${safeId}'))" class="mt-2 w-full rounded-xl bg-indigo-50 px-3 py-2.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100"><i class="fa-solid fa-clipboard-check mr-1"></i>Catat Stok Opname</button><div class="mt-2 grid grid-cols-2 gap-2"><button type="button" onclick="openStockHistory(decodeURIComponent('${safeId}'))" class="rounded-xl bg-slate-100 px-3 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-200"><i class="fa-solid fa-clock-rotate-left mr-1"></i>Riwayat</button><button type="button" onclick="promptStockDelete(decodeURIComponent('${safeId}'))" class="rounded-xl bg-rose-50 px-3 py-2.5 text-xs font-bold text-rose-600 hover:bg-rose-100"><i class="fa-solid fa-trash-can mr-1"></i>Hapus</button></div></article>`;
        })
        .join("")
    : '<div class="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-400">Barang tidak ditemukan.</div>';
};

window.openAdminPwaAddStockItem = function () {
  if (!canEditOperationalData()) return showToast("Role Anda tidak dapat mengubah stok barang", "error");
  document.querySelector("#adminPwaAddStockModal form")?.reset();
  const openingDate = document.getElementById("adminPwaNewItemDate");
  if (openingDate) openingDate.value = getLocalDateString();
  const modal = document.getElementById("adminPwaAddStockModal");
  modal?.classList.remove("hidden");
  modal?.classList.add("flex");
};

window.submitAdminPwaAddStockItem = async function (event) {
  if (!canEditOperationalData()) return showToast("Role Anda tidak dapat mengubah stok barang", "error");
  event.preventDefault();
  const button = document.getElementById("adminPwaAddStockSaveButton");
  const name = document.getElementById("adminPwaNewItemName").value.trim();
  const unit = document.getElementById("adminPwaNewItemUnit").value.trim();
  const id = getInventoryDocumentId(name, unit);
  const item = {
    id,
    nama: name,
    tipe: document.getElementById("adminPwaNewItemType").value,
    satuan: unit,
    datang: Number(
      document.getElementById("adminPwaNewItemOpeningStock").value || 0,
    ),
    minimumStock: Number(
      document.getElementById("adminPwaNewItemMinimum").value || 0,
    ),
    stockHistory: [],
  };
  if (!item.nama || !item.satuan || item.datang < 0 || item.minimumStock < 0)
    return;
  if (window.appState.inventoryItems.some((entry) => String(entry.id) === id))
    return showToast(
      "Barang dan satuan tersebut sudah ada di daftar stok",
      "info",
    );
  if (item.datang > 0)
    item.stockHistory.push({
      type: "masuk",
      quantity: item.datang,
      stockBefore: 0,
      stockAfter: item.datang,
      date: document.getElementById("adminPwaNewItemDate").value,
      note: "Saldo awal",
      createdAt: new Date().toISOString(),
    });
  setButtonLoading(button, true, "Menyimpan...");
  try {
    const existing = await getDoc(doc(db, "inventory_items", id));
    if (existing.exists())
      return showToast(
        "Barang dan satuan tersebut sudah ada di daftar stok",
        "info",
      );
    await setDoc(doc(db, "inventory_items", id), item);
    window.appState.inventoryItems.unshift(item);
    renderAdminPwaStock();
    renderStockTable();
    renderAdminPwaDashboard();
    closeStockModal("adminPwaAddStockModal");
    showToast("Barang stok berhasil ditambahkan ke Firestore", "success");
  } catch (error) {
    showToast(error.message || "Barang gagal disimpan ke Firestore", "error");
  } finally {
    setButtonLoading(button, false);
  }
};

function renderAdminPwaProfile() {
  const user = window.appState.user;
  const photo = document.getElementById("adminProfilePhoto");
  const name = document.getElementById("adminProfileName");
  const email = document.getElementById("adminProfileEmail");
  const role = document.getElementById("adminProfileRole");
  if (photo)
    photo.src =
      user?.photoURL ||
      getSppHeaderSettings().foundationLogoDataUrl ||
      "./assets/icon-192.svg";
  if (name) name.textContent = user?.displayName || "Pengguna";
  if (email) email.textContent = user?.email || "Belum login";
  if (role)
    role.textContent =
      getRoleLabel();
}

function observeAdminArrivalSentinel() {
  adminArrivalObserver?.disconnect();
  const sentinel = document.getElementById("adminArrivalScrollSentinel");
  if (!sentinel || !("IntersectionObserver" in window)) return;
  adminArrivalObserver = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        adminArrivalVisibleCount += ADMIN_ARRIVAL_PAGE_SIZE;
        renderAdminArrivalPage();
      }
    },
    { rootMargin: "180px" },
  );
  adminArrivalObserver.observe(sentinel);
}

function getLocalDateString(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function formatDateID(value) {
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString("id-ID", { dateStyle: "medium" });
}

async function compressArrivalPhoto(file, options = {}) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(
      "Foto tidak dapat dibaca. Pilih gambar JPG, PNG, atau WebP.",
    );
  }
  const maxDimension = Number(options.maxDimension) || 1280;
  const maxBytes = Number(options.maxBytes) || 360 * 1024;
  const minQuality = Number.isFinite(options.minQuality)
    ? options.minQuality
    : 0.36;
  const scale = Math.min(
    1,
    maxDimension / Math.max(bitmap.width, bitmap.height),
  );
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("Perangkat tidak dapat mengompres foto ini.");
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  let quality = 0.68;
  let blob = await new Promise((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", quality),
  );
  while (blob && blob.size > maxBytes && quality > minQuality) {
    quality = Math.max(minQuality, quality - 0.08);
    blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", quality),
    );
  }
  if (!blob || blob.size > maxBytes)
    throw new Error(
      "Foto masih terlalu besar setelah dikompres. Ambil foto dengan resolusi lebih rendah.",
    );
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Foto gagal diproses."));
    reader.readAsDataURL(blob);
  });
  return {
    dataUrl,
    sizeBytes: blob.size,
    width: canvas.width,
    height: canvas.height,
  };
}

window.renderAdminArrivalPage = renderAdminArrivalPage;

window.openAdminArrival = function (itemId) {
  if (!canEditOperationalData()) return showToast("Role Anda tidak dapat mencatat penerimaan barang", "error");
  const itemType = getAdminArrivalType();
  const item = getAdminArrivalItems(itemType).find(
    (entry) => String(entry.id) === String(itemId),
  );
  const selectedDate =
    document.getElementById("adminArrivalFilterDate")?.value ||
    getLocalDateString();
  if (
    !item ||
    (item.statusAdmin || "Pending") !== "Pending" ||
    String(item.tanggal || "") < selectedDate ||
    String(item.tanggal || "") >
      (document.getElementById("adminArrivalFilterDateTo")?.value ||
        selectedDate)
  ) {
    showToast(
      "Barang ini tidak lagi berstatus Pending untuk tanggal terpilih",
      "error",
    );
    renderAdminArrivalPage();
    return;
  }
  if (!window.appState.user) {
    showToast(
      "Login Google terlebih dahulu untuk mencatat penerimaan",
      "error",
    );
    return;
  }

  document.getElementById("adminArrivalForm").reset();
  document.getElementById("adminArrivalItemId").value = item.id;
  document.getElementById("adminArrivalItemType").value = itemType;
  document.getElementById("adminArrivalItemName").textContent =
    item.nama || item.name || "Barang";
  document.getElementById("adminArrivalNeedQuantity").textContent =
    `Jumlah kebutuhan: ${Number(item.kebutuhan || 0).toLocaleString("id-ID")} ${item.satuan || "unit"}`;
  document.getElementById("adminArrivalUnit").textContent =
    item.satuan || "unit";
  const now = new Date();
  document.getElementById("adminArrivalDate").value = getLocalDateString(now);
  document.getElementById("adminArrivalTime").value =
    `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  document.getElementById("adminArrivalPhotoPreview").classList.add("hidden");
  document.getElementById("adminArrivalModal").classList.remove("hidden");
  document.getElementById("adminArrivalModal").classList.add("flex");
};

window.closeAdminArrivalModal = function () {
  document.getElementById("adminArrivalModal")?.classList.add("hidden");
  document.getElementById("adminArrivalModal")?.classList.remove("flex");
  document.getElementById("adminArrivalForm")?.reset();
  document.getElementById("adminArrivalPhotoPreview")?.classList.add("hidden");
  if (adminArrivalPhotoPreviewUrl) {
    URL.revokeObjectURL(adminArrivalPhotoPreviewUrl);
    adminArrivalPhotoPreviewUrl = null;
  }
};

window.viewAdminArrivalPhoto = async function (photoId) {
  try {
    const photoSnapshot = await getDoc(
      doc(db, "barang_arrival_photos", String(photoId)),
    );
    const data = photoSnapshot.exists() ? photoSnapshot.data() : null;
    const dataUrl =
      data?.dataUrl || data?.base64 || data?.foto || data?.image || "";
    const resolvedDataUrl = dataUrl || (data?.driveFileId
      ? await downloadDriveImageDataUrl(data.driveFileId)
      : "");
    if (!resolvedDataUrl) throw new Error("Foto bukti tidak ditemukan.");
    const view = document.getElementById("adminArrivalPhotoViewModal");
    const image = document.getElementById("adminArrivalPhotoViewImage");
    if (!view || !image) return;
    image.src = resolvedDataUrl;
    view.classList.remove("hidden");
    view.classList.add("flex");
  } catch (error) {
    showToast(error.message || "Foto gagal dibuka.", "error");
  }
};

window.closeAdminArrivalPhotoView = function () {
  const view = document.getElementById("adminArrivalPhotoViewModal");
  const image = document.getElementById("adminArrivalPhotoViewImage");
  if (image) image.src = "";
  view?.classList.add("hidden");
  view?.classList.remove("flex");
};

window.submitAdminArrival = async function (event) {
  if (!canEditOperationalData()) return showToast("Role Anda tidak dapat mencatat penerimaan barang", "error");
  event.preventDefault();
  const itemId = document.getElementById("adminArrivalItemId").value;
  const itemType = document.getElementById("adminArrivalItemType").value;
  const itemCollection =
    itemType === "operasional" ? "operational_items" : "mbg_items";
  const currentItems = getAdminArrivalItems(itemType);
  const item = currentItems.find(
    (entry) => String(entry.id) === String(itemId),
  );
  const quantity = Number(
    document.getElementById("adminArrivalQuantity").value,
  );
  const file = document.getElementById("adminArrivalPhoto").files?.[0];
  const date = document.getElementById("adminArrivalDate").value;
  const time = document.getElementById("adminArrivalTime").value;
  if (!item || (item.statusAdmin || "Pending") !== "Pending") {
    showToast("Barang tidak ditemukan atau statusnya bukan Pending", "error");
    return;
  }
  if (String(item.tanggal || "") !== date) {
    showToast(
      "Tanggal datang tetap harus sesuai dengan tanggal barang",
      "error",
    );
    return;
  }
  if (!window.appState.user) {
    showToast(
      "Login Google terlebih dahulu untuk mencatat penerimaan",
      "error",
    );
    return;
  }
  if (!file || !file.type.startsWith("image/")) {
    showToast("Pilih foto bukti penerimaan dalam format gambar", "error");
    return;
  }
  if (file.size > 20 * 1024 * 1024) {
    showToast("Ukuran foto asli maksimal 20 MB sebelum dikompres", "error");
    return;
  }
  if (!Number.isFinite(quantity) || quantity <= 0 || !date || !time) {
    showToast("Isi jumlah, tanggal, dan jam penerimaan dengan benar", "error");
    return;
  }

  const submitButton = document.getElementById("adminArrivalSubmitButton");
  setButtonLoading(submitButton, true, "Mengompres foto...");
  let photoRef = null;
  let parentItemSaved = false;
  try {
    const compressedPhoto = await compressArrivalPhoto(file);
    submitButton.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i><span>Menyiapkan folder Drive...</span>';
    const accessToken = await getSppDriveAccessToken();
    const drivePhoto = await uploadArrivalPhotoToDrive(
      file,
      item,
      itemType,
      date,
      accessToken,
      (progress) => {
        submitButton.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i><span>Mengunggah foto ke Drive ${progress}%</span>`;
      },
    );
    submitButton.innerHTML =
      '<i class="fa-solid fa-spinner fa-spin"></i><span>Menyimpan ke Firestore...</span>';
    const receivedAt = new Date(`${date}T${time}`);
    const recordedAt = new Date().toISOString();
    const note = document.getElementById("adminArrivalNote").value.trim();
    let inventoryId = null;
    let inventoryRef = null;
    let inventoryItem = null;
    let updatedInventoryItem = null;
    if (itemType !== "operasional") {
      inventoryId = getInventoryDocumentId(
        item.nama || item.name || "Barang",
        item.satuan || "unit",
      );
      inventoryRef = doc(db, "inventory_items", inventoryId);
      const inventorySnapshot = await getDoc(inventoryRef);
      const cachedInventoryItem =
        window.appState.inventoryItems.find(
          (entry) => String(entry.id) === inventoryId,
        ) || {};
      inventoryItem = inventorySnapshot.exists()
        ? { id: inventorySnapshot.id, ...inventorySnapshot.data() }
        : cachedInventoryItem;
      const stockBefore = Number(inventoryItem.datang || 0);
      updatedInventoryItem = {
        nama: inventoryItem.nama || item.nama || item.name || "Barang",
        tipe: inventoryItem.tipe || item.tipe || "Umum",
        satuan: inventoryItem.satuan || item.satuan || "unit",
        datang: stockBefore + quantity,
        sourcePlanningItemIds: [
          ...new Set([...(inventoryItem.sourcePlanningItemIds || []), String(item.id)]),
        ],
        stockHistory: [
          ...(Array.isArray(inventoryItem.stockHistory)
            ? inventoryItem.stockHistory
            : []),
          {
            type: "masuk",
            quantity,
            date,
            note: note || "Penerimaan dicatat melalui PWA Admin",
            stockBefore,
            stockAfter: stockBefore + quantity,
            createdAt: recordedAt,
          },
        ],
      };
    }
    photoRef = doc(collection(db, "barang_arrival_photos"));
    const arrival = {
      id: photoRef.id,
      quantity,
      receivedDate: date,
      receivedTime: time,
      receivedAt: receivedAt.toISOString(),
      recordedAt,
      receivedBy: window.appState.user.email || window.appState.user.uid,
      note,
      photoId: photoRef.id,
      photoSizeBytes: compressedPhoto.sizeBytes,
      photoWidth: compressedPhoto.width,
      photoHeight: compressedPhoto.height,
      ...drivePhoto,
    };
    const updatedItem = {
      ...item,
      statusAdmin: "ACC",
      arrivalHistory: [
        ...(Array.isArray(item.arrivalHistory) ? item.arrivalHistory : []),
        arrival,
      ],
    };
    const batch = writeBatch(db);
    batch.set(photoRef, {
      itemId: String(item.id),
      itemType,
      itemName: item.nama || item.name || "Barang",
      receivedDate: date,
      receivedTime: time,
      receivedBy: window.appState.user.email || window.appState.user.uid,
      createdAt: recordedAt,
      mimeType: "image/jpeg",
      sizeBytes: compressedPhoto.sizeBytes,
      ...drivePhoto,
    });
    batch.set(doc(db, itemCollection, String(item.id)), updatedItem);
    if (itemType !== "operasional") batch.set(inventoryRef, updatedInventoryItem);
    await batch.commit();
    parentItemSaved = true;
    await writeDashboardAudit(itemCollection, String(item.id), "ubah", item, updatedItem);
    if (itemType !== "operasional") {
      await writeDashboardAudit("inventory_items", inventoryId, inventoryItem ? "ubah" : "tambah", inventoryItem || {}, updatedInventoryItem);
    }
    const updatedItems = currentItems.map((entry) =>
      String(entry.id) === String(item.id) ? updatedItem : entry,
    );
    if (itemType === "operasional")
      window.appState.barangOperasional = updatedItems;
    else window.appState.barang = updatedItems;
    if (itemType !== "operasional") {
      const inventoryIndex = window.appState.inventoryItems.findIndex(
        (entry) => String(entry.id) === inventoryId,
      );
      const nextInventoryItem = { id: inventoryId, ...updatedInventoryItem };
      if (inventoryIndex < 0)
        window.appState.inventoryItems.unshift(nextInventoryItem);
      else window.appState.inventoryItems[inventoryIndex] = nextInventoryItem;
    }
    renderAdminArrivalPage();
    if (itemType !== "operasional") renderStockTable();
    renderBarangTable();
    renderAdminPwaDashboard();
    renderAdminPwaStock();
    updateDashboardMetrics();
    closeAdminArrivalModal();
    showToast(
      `Foto tersimpan di Drive/${itemType === "operasional" ? "Operasional" : "Bahan Baku"}/${formatAdminBeritaAcaraFolderName(date)} dengan nama ${drivePhoto.driveFileName}`,
      "success",
    );
  } catch (error) {
    if (photoRef && !parentItemSaved) await deleteDoc(photoRef).catch(() => {});
    showToast(
      parentItemSaved
        ? `Penerimaan tersimpan, tetapi foto mungkin gagal dibersihkan dari data browser: ${error.message}`
        : error.message || "Penerimaan barang gagal disimpan.",
      "error",
    );
  } finally {
    setButtonLoading(submitButton, false);
  }
};

window.renderStockTable = function () {
  const tbody = document.getElementById("stockTableBody");
  const summary = document.getElementById("stockSummary");
  if (!tbody || !summary) return;

  if (!window.appState.inventoryLoaded) {
    tbody.innerHTML =
      '<tr><td colspan="5" class="py-10 text-center text-sky-700"><i class="fa-solid fa-spinner fa-spin mr-2"></i>Memuat stok...</td></tr>';
    return;
  }
  const items = window.appState.inventoryItems;
  const stockState = (item) => {
    return Number(item.datang) > 0 ? "available" : "empty";
  };
  const counts = {
    total: items.length,
    available: items.filter((item) => stockState(item) === "available").length,
    empty: items.filter((item) => stockState(item) === "empty").length,
    low: getLowStockInventoryItems(items).length,
  };
  summary.innerHTML = `
    <div class="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm"><p class="text-xs font-bold uppercase tracking-wider text-slate-400">Jenis Barang</p><p class="text-2xl font-extrabold text-slate-800 mt-2">${counts.total.toLocaleString("id-ID")}</p><p class="text-[11px] text-slate-500 mt-1">Total barang terdaftar</p></div>
    <div class="bg-white p-5 rounded-2xl border border-emerald-200 shadow-sm"><p class="text-xs font-bold uppercase tracking-wider text-slate-400">Stok Tersedia</p><p class="text-2xl font-extrabold text-emerald-600 mt-2">${counts.available.toLocaleString("id-ID")}</p><p class="text-[11px] text-slate-500 mt-1">Barang dengan saldo lebih dari nol</p></div>
    <div class="bg-white p-5 rounded-2xl border border-red-200 shadow-sm"><p class="text-xs font-bold uppercase tracking-wider text-slate-400">Stok Kosong</p><p class="text-2xl font-extrabold text-red-600 mt-2">${counts.empty.toLocaleString("id-ID")}</p><p class="text-[11px] text-slate-500 mt-1">Barang tanpa saldo stok</p></div>
    <div class="bg-white p-5 rounded-2xl border border-amber-200 shadow-sm"><p class="text-xs font-bold uppercase tracking-wider text-slate-400">Perlu Restok</p><p class="text-2xl font-extrabold text-amber-600 mt-2">${counts.low.toLocaleString("id-ID")}</p><p class="text-[11px] text-slate-500 mt-1">Saldo menyentuh batas minimum</p></div>
  `;

  const query = (document.getElementById("stockSearch")?.value || "")
    .trim()
    .toLowerCase();
  const filter = document.getElementById("stockFilter")?.value || "all";
  const filtered = items.filter((item) => {
    const matchesName = (item.nama || item.name || "")
      .toLowerCase()
      .includes(query);
    const state = stockState(item);
    const isLow =
      Number(item.minimumStock || 0) > 0 &&
      Number(item.datang || 0) <= Number(item.minimumStock || 0);
    return (
      matchesName &&
      (filter === "all" || filter === state || (filter === "low" && isLow))
    );
  });

  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="5" class="text-center py-10 text-slate-400">${items.length ? "Tidak ada barang yang cocok dengan filter." : "Belum ada data barang."}</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered
    .map((item) => {
      const arrived = Number(item.datang) || 0;
      const state = stockState(item);
      const minimum = Number(item.minimumStock || 0);
      const low = minimum > 0 && arrived <= minimum;
      const stateLabel = low
        ? "Perlu restok"
        : state === "empty"
          ? "Kosong"
          : "Tersedia";
      const stateStyle = low
        ? "bg-amber-100 text-amber-800"
        : state === "empty"
          ? "bg-red-100 text-red-700"
          : "bg-emerald-100 text-emerald-700";
      return `<tr class="hover:bg-slate-50/80 ${low ? "bg-amber-50/40" : ""}"><td class="py-3.5 px-5"><p class="font-bold text-slate-800">${escapeHtml(item.nama || item.name || "-")}</p><p class="text-[10px] text-slate-400 mt-1">ID: ${escapeHtml(item.id)}</p></td><td class="py-3.5 px-5">${escapeHtml(item.tipe || "Utama")}</td><td class="py-3.5 px-5 text-right font-bold text-slate-800 whitespace-nowrap">${arrived.toLocaleString("id-ID")} ${escapeHtml(item.satuan || "")}${minimum > 0 ? `<p class="mt-1 text-[10px] font-normal ${low ? "text-amber-700" : "text-slate-400"}">Minimum ${minimum.toLocaleString("id-ID")} ${escapeHtml(item.satuan || "")}</p>` : ""}</td><td class="py-3.5 px-5"><span class="px-2.5 py-1 rounded-full text-[10px] font-bold ${stateStyle}">${stateLabel}</span></td><td class="py-3.5 px-5 text-right whitespace-nowrap"><button type="button" onclick="openStockUpdate('${escapeHtml(item.id)}')" class="px-2.5 py-2 bg-sky-50 text-sky-700 rounded-lg font-semibold hover:bg-sky-100" title="Catat barang masuk atau keluar"><i class="fa-solid fa-pen-to-square mr-1"></i>Update</button><button type="button" onclick="openStockMinimum('${escapeHtml(item.id)}')" class="px-2.5 py-2 ml-1 bg-amber-50 text-amber-700 rounded-lg font-semibold hover:bg-amber-100" title="Atur batas minimum"><i class="fa-solid fa-bell"></i></button><button type="button" onclick="openStockHistory('${escapeHtml(item.id)}')" class="px-2.5 py-2 ml-1 bg-slate-100 text-slate-600 rounded-lg font-semibold hover:bg-slate-200" title="Lihat riwayat"><i class="fa-solid fa-clock-rotate-left mr-1"></i>Riwayat</button><button type="button" onclick="promptStockDelete('${escapeHtml(item.id)}')" class="px-2.5 py-2 ml-1 bg-red-50 text-red-600 rounded-lg font-semibold hover:bg-red-100" title="Hapus barang"><i class="fa-solid fa-trash-can"></i></button></td></tr>`;
    })
    .join("");
};

window.closeStockModal = function (modalId) {
  document.getElementById(modalId)?.classList.add("hidden");
};

function getSppHeaderSettings() {
  let cachedSettings = {};
  try {
    cachedSettings = JSON.parse(localStorage.getItem("mbgKitchenSettings") || "{}");
  } catch {
    cachedSettings = {};
  }
  const liveSettings = window.appState?.kitchenSettings || {};
  const settings = { ...cachedSettings, ...liveSettings };
  ["sppPicSignatureDataUrl", "sppAccountantSignatureDataUrl", "sppHeadSignatureDataUrl", "sppHeadStampDataUrl"].forEach((key) => {
    if (!settings[key]) settings[key] = cachedSettings[key] || "";
  });
  const signerProfiles = [
    { role: USER_ROLES.SPPG_PIC, nameKey: "sppPicName", signatureKey: "sppPicSignatureDataUrl" },
    { role: USER_ROLES.ACCOUNTANT, nameKey: "sppAccountantName", signatureKey: "sppAccountantSignatureDataUrl" },
    { role: USER_ROLES.SPPG_HEAD, nameKey: "sppHeadName", signatureKey: "sppHeadSignatureDataUrl" },
  ];
  signerProfiles.forEach(({ role, nameKey, signatureKey }) => {
    const currentName = String(settings[nameKey] || "").trim();
    const hasRealName = currentName && !/^(?:nama\b|_+$)/i.test(currentName);
    if (hasRealName && settings[signatureKey]) return;
    const account = (window.appState?.users || []).find(
      (user) => user.role === role && user.active === true,
    );
    if (!account) return;
    const accountName = String(
      account.displayName || account.name || account.driverName || "",
    ).trim();
    const degree = String(account.gelar || "").trim().replace(/^,+|,+$/g, "");
    if (!hasRealName && accountName)
      settings[nameKey] = `${accountName}${degree ? `, ${degree}` : ""}`;
    if (!settings[signatureKey] && account.signatureDataUrl)
      settings[signatureKey] = account.signatureDataUrl;
  });
  return settings;
}

function getLocalSppSignatureLayout(letterId) {
  if (!letterId) return {};
  try {
    const key = `mbgSppSignatureLayouts:${auth.currentUser?.uid || "anonymous"}`;
    const saved = JSON.parse(localStorage.getItem(key) || "{}");
    return saved[String(letterId)] || {};
  } catch {
    return {};
  }
}

function renderSidebarBrandLogo() {
  const settings = getSppHeaderSettings();
  const logoUrl = settings.leftLogoDataUrl || settings.foundationLogoDataUrl;
  const brandHeader = document.querySelector(
    "#sidebar > div:first-child > div:first-child",
  );
  if (!brandHeader) return;

  const container = brandHeader.firstElementChild;
  if (container) {
    container.classList.add(
      "sidebar-brand-mark",
      "shrink-0",
      "overflow-hidden",
    );
    if (typeof logoUrl === "string" && logoUrl.startsWith("data:image/")) {
      let image = container.querySelector("img");
      if (!image) {
        image = document.createElement("img");
        image.alt = "Logo yayasan";
        image.className =
          "block h-full w-full rounded-xl bg-white object-contain p-0.5";
        container.replaceChildren(image);
      }
      if (image.src !== logoUrl) image.src = logoUrl;
      container.classList.remove(
        "bg-gradient-to-tr",
        "from-sky-500",
        "to-emerald-400",
        "text-white",
        "shadow-sky-500/20",
      );
      container.classList.add("bg-white");
    } else {
      container.classList.remove("bg-white");
      container.classList.add(
        "bg-gradient-to-tr",
        "from-sky-500",
        "to-emerald-400",
        "text-white",
      );
      if (!container.querySelector("i")) {
        const icon = document.createElement("i");
        icon.className = "fa-solid fa-utensils text-lg";
        container.replaceChildren(icon);
      }
    }
  }

  const title = brandHeader.querySelector("h1");
  const subtitle = brandHeader.querySelector("p");
  if (title) {
    title.textContent = settings.kitchenName?.trim() || "MBG System";
    title.classList.add("truncate");
  }
  if (subtitle) {
    subtitle.textContent =
      settings.foundationName?.trim() || "Makan Bergizi Gratis";
    subtitle.classList.add("truncate");
  }
  brandHeader.lastElementChild?.classList.add("min-w-0", "flex-1");
}

function renderConfiguredAppIcons() {
  const settings = getSppHeaderSettings();
  const logoUrl = settings.leftLogoDataUrl || settings.foundationLogoDataUrl;
  const hasCustomLogo =
    typeof logoUrl === "string" && logoUrl.startsWith("data:image/");
  const currentPage = location.pathname.split("/").pop() || "index.html";
  const isAdminPwa = currentPage === "admin-penerimaan.html";
  const iconUrl = isAdminPwa
    ? "./assets/pwa-admin-192.svg?v=3"
    : hasCustomLogo
      ? logoUrl
      : "./assets/icon-192.svg";

  document
    .querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]')
    .forEach((link) => {
      link.href = iconUrl;
      link.type = hasCustomLogo
        ? logoUrl.slice(5, logoUrl.indexOf(";")) || "image/webp"
        : "image/svg+xml";
    });

  const pwaBrandIcon = document.getElementById("adminPwaBrandIcon");
  if (pwaBrandIcon) {
    if (hasCustomLogo) {
      let image = pwaBrandIcon.querySelector("img");
      if (!image) {
        image = document.createElement("img");
        image.alt = "Logo yayasan";
        image.className =
          "h-full w-full rounded-2xl bg-white object-contain p-0.5";
        pwaBrandIcon.replaceChildren(image);
      }
      if (image.src !== logoUrl) image.src = logoUrl;
      pwaBrandIcon.classList.remove("bg-sky-700", "text-white");
      pwaBrandIcon.classList.add("overflow-hidden", "bg-white");
    } else {
      pwaBrandIcon.classList.remove("overflow-hidden", "bg-white");
      pwaBrandIcon.classList.add("bg-sky-700", "text-white");
      if (!pwaBrandIcon.querySelector("i")) {
        const icon = document.createElement("i");
        icon.className = "fa-solid fa-box-open";
        pwaBrandIcon.replaceChildren(icon);
      }
    }
  }

  const profilePhoto = document.getElementById("adminProfilePhoto");
  if (profilePhoto && !window.appState.user?.photoURL)
    profilePhoto.src = iconUrl;
}

window.renderSidebarBrandLogo = renderSidebarBrandLogo;
window.addEventListener("storage", (event) => {
  if (event.key === window.getKitchenSettingsStorageKey()) {
    renderSidebarBrandLogo();
    renderConfiguredAppIcons();
  }
});
window.addEventListener("mbg-kitchen-settings-updated", () => {
  renderSidebarBrandLogo();
  renderConfiguredAppIcons();
  updateDashboardProcurementSummary();
  renderApprovedStockModeSetting();
});
function renderApprovedStockModeSetting() {
  const select = document.getElementById("approvedStockMode");
  if (!select) return;
  const isOperational = isOperationalPage();
  select.closest("[data-approved-stock-settings]")?.classList.toggle("hidden", isOperational);
  select.value = window.appState.kitchenSettings?.approvedItemStockMode === "automatic"
    ? "automatic"
    : "manual";
  select.disabled = !canEditOperationalData();
  document.getElementById("approvedStockModeHint")?.classList.toggle("hidden", !select.disabled);
}

window.saveApprovedStockMode = async function (value) {
  if (!canEditOperationalData()) {
    renderApprovedStockModeSetting();
    return showToast("Role Anda tidak dapat mengubah pengaturan stok", "error");
  }
  const mode = value === "automatic" ? "automatic" : "manual";
  const select = document.getElementById("approvedStockMode");
  if (select) select.disabled = true;
  try {
    const current = window.appState.kitchenSettings || {};
    const settings = {
      ...current,
      approvedItemStockMode: mode,
      updatedAt: new Date().toISOString(),
      updatedBy: normalizeAccountEmail(window.appState.user?.email),
    };
    await setDoc(doc(db, "app_settings", "organization"), settings, { merge: true });
    window.appState.kitchenSettings = settings;
    try { localStorage.setItem(window.getKitchenSettingsStorageKey(), JSON.stringify(settings)); } catch {}
    window.dispatchEvent(new Event("mbg-kitchen-settings-updated"));
    showToast(mode === "automatic"
      ? "ACC akuntan berikutnya akan menambahkan barang ke stok"
      : "Mode stok manual disimpan", "success");
  } catch (error) {
    renderApprovedStockModeSetting();
    showToast(error.message || "Pengaturan stok gagal disimpan", "error");
  } finally {
    if (select) select.disabled = !canEditOperationalData();
  }
};
window.saveKitchenSettingsToFirebase = async function (settings) {
  const savedSettings = {
    ...settings,
    updatedAt: new Date().toISOString(),
    updatedBy: normalizeAccountEmail(window.appState.user?.email),
  };
  await setDoc(doc(db, "app_settings", "organization"), savedSettings, {
    merge: true,
  });
  const latitude = Number(savedSettings.kitchenLatitude);
  const longitude = Number(savedSettings.kitchenLongitude);
  const hasAttendanceLocation = Boolean(savedSettings.kitchenLatitude && savedSettings.kitchenLongitude)
    && Number.isFinite(latitude) && Number.isFinite(longitude);
  const attendanceConfigRef = doc(db, "attendance_config", "organization");
  const attendanceConfigSnapshot = await getDoc(attendanceConfigRef);
  const configuredRadius = Number(attendanceConfigSnapshot.data()?.radiusMeters || savedSettings.attendanceRadiusMeters) || 100;
  await setDoc(doc(db, "attendance_config", "organization"), {
    enabled: hasAttendanceLocation,
    latitude: hasAttendanceLocation ? latitude : null,
    longitude: hasAttendanceLocation ? longitude : null,
    radiusMeters: Math.min(2000, Math.max(20, configuredRadius)),
    updatedAt: new Date().toISOString(),
    updatedBy: normalizeAccountEmail(window.appState.user?.email),
  }, { merge: true });
  window.appState.kitchenSettings = savedSettings;
  try {
    localStorage.setItem(window.getKitchenSettingsStorageKey(), JSON.stringify(savedSettings));
  } catch {}
  window.dispatchEvent(new Event("mbg-kitchen-settings-updated"));
  return savedSettings;
};
window.saveAttendanceRadiusSetting = async function (radiusMeters) {
  if (!isAdminRole()) throw new Error("Hanya Admin, Aslap, dan Super Admin yang dapat mengubah radius absensi.");
  const radius = Number(radiusMeters);
  if (!Number.isFinite(radius) || radius < 20 || radius > 2000) throw new Error("Radius absensi harus antara 20 sampai 2.000 meter.");
  const settings = window.appState.kitchenSettings || {};
  const latitude = Number(settings.kitchenLatitude);
  const longitude = Number(settings.kitchenLongitude);
  const hasAttendanceLocation = Boolean(settings.kitchenLatitude && settings.kitchenLongitude)
    && Number.isFinite(latitude) && Number.isFinite(longitude);
  const config = {
    enabled: hasAttendanceLocation,
    latitude: hasAttendanceLocation ? latitude : null,
    longitude: hasAttendanceLocation ? longitude : null,
    radiusMeters: radius,
    updatedAt: new Date().toISOString(),
    updatedBy: normalizeAccountEmail(window.appState.user?.email),
  };
  await setDoc(doc(db, "attendance_config", "organization"), config, { merge: true });
  window.appState.attendanceConfig = { ...(window.appState.attendanceConfig || {}), ...config };
  window.dispatchEvent(new Event("mbg-attendance-config-updated"));
  return config;
};
window.saveAttendanceRadiusFromAbsensi = async function (event) {
  event.preventDefault();
  const input = document.getElementById("absensiRadiusMeters");
  const button = document.getElementById("absensiRadiusSaveBtn");
  if (!input || !button) return;
  const original = button.innerHTML;
  button.disabled = true;
  button.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1"></i>Menyimpan...';
  try {
    await window.saveAttendanceRadiusSetting(input.value);
    showToast("Radius absensi berhasil disimpan", "success");
  } catch (error) {
    showToast(error.message || "Radius absensi gagal disimpan", "error");
  } finally {
    button.disabled = false;
    button.innerHTML = original;
  }
};
window.saveAttendancePeriodFromAbsensi = async function (event) {
  event.preventDefault();
  if (!isAdminRole()) return showToast("Anda tidak memiliki akses mengubah periode aplikasi", "error");
  const start = document.getElementById("absensiPeriodStart")?.value || "";
  const end = document.getElementById("absensiPeriodEnd")?.value || "";
  const today = getLocalDateString();
  const button = document.getElementById("absensiPeriodSaveBtn");
  const modalError = document.getElementById("dashboardPeriodModalError");
  if (!start || !end) {
    if (modalError) { modalError.textContent = "Tanggal mulai dan akhir periode wajib diisi."; modalError.classList.remove("hidden"); }
    return;
  }
  if (end < start) {
    if (modalError) { modalError.textContent = "Tanggal akhir periode harus setelah tanggal mulai."; modalError.classList.remove("hidden"); }
    return;
  }
  const durationDays = Math.round((new Date(`${end}T12:00:00`) - new Date(`${start}T12:00:00`)) / 86400000) + 1;
  if (durationDays > 14) {
    if (modalError) { modalError.textContent = "Satu periode tidak boleh lebih dari 14 hari."; modalError.classList.remove("hidden"); }
    return;
  }
  if (start < today || end < today) {
    if (modalError) { modalError.textContent = "Pilih tanggal hari ini atau setelahnya."; modalError.classList.remove("hidden"); }
    return;
  }
  const original = button?.innerHTML || "Simpan periode";
  if (button) { button.disabled = true; button.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1"></i>Menyimpan...'; }
  try {
    const previousConfig = window.appState.attendanceConfig || {};
    const periodHistory = Array.isArray(previousConfig.periodHistory) ? [...previousConfig.periodHistory] : [];
    if (previousConfig.periodStart && previousConfig.periodEnd
      && (previousConfig.periodStart !== start || previousConfig.periodEnd !== end)) {
      periodHistory.push({ start: previousConfig.periodStart, end: previousConfig.periodEnd, action: "diganti", changedAt: new Date().toISOString() });
    }
    const config = {
      ...previousConfig,
      periodStart: start,
      periodEnd: end,
      periodHistory: periodHistory.slice(-50),
      updatedAt: new Date().toISOString(),
      updatedBy: normalizeAccountEmail(window.appState.user?.email),
    };
    await setDoc(doc(db, "attendance_config", "organization"), config, { merge: true });
    await setDoc(doc(db, "app_settings", "organization"), {
      periodStart: start,
      periodEnd: end,
      periodUpdatedAt: config.updatedAt,
    }, { merge: true });
    window.appState.attendanceConfig = config;
    renderDashboardPeriodHistory();
    updateDashboardAttendancePeriod();
    renderPMCards();
    window.dispatchEvent(new Event("mbg-attendance-config-updated"));
    closeDashboardPeriodModal();
    showToast("Periode aktif aplikasi berhasil disimpan", "success");
  } catch (error) {
    showToast(error.message || "Periode rekap relawan gagal disimpan", "error");
  } finally {
    if (button) { button.disabled = false; button.innerHTML = original; }
  }
};
window.resetDashboardPeriod = async function () {
  if (!isAdminRole()) return showToast("Anda tidak memiliki akses mengatur periode aplikasi", "error");
  const current = window.appState.attendanceConfig || {};
  if (!current.periodStart || !current.periodEnd) return;
  if (!(await showConfirmModal("Reset periode aktif? Periode ini akan tersimpan di riwayat.", "Ya, reset periode"))) return;
  const button = document.getElementById("dashboardPeriodResetBtn");
  const original = button?.innerHTML || "Reset";
  if (button) { button.disabled = true; button.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1"></i>Mereset...'; }
  try {
    const periodHistory = [...(Array.isArray(current.periodHistory) ? current.periodHistory : []), {
      start: current.periodStart,
      end: current.periodEnd,
      action: "reset",
      changedAt: new Date().toISOString(),
    }].slice(-50);
    await setDoc(doc(db, "attendance_config", "organization"), {
      periodStart: deleteField(),
      periodEnd: deleteField(),
      periodHistory,
      updatedAt: new Date().toISOString(),
      updatedBy: normalizeAccountEmail(window.appState.user?.email),
    }, { merge: true });
    await setDoc(doc(db, "app_settings", "organization"), {
      periodStart: deleteField(),
      periodEnd: deleteField(),
      periodUpdatedAt: deleteField(),
    }, { merge: true });
    const nextConfig = { ...current, periodHistory };
    delete nextConfig.periodStart;
    delete nextConfig.periodEnd;
    window.appState.attendanceConfig = nextConfig;
    updateDashboardAttendancePeriod();
    renderPMCards();
    renderDashboardPeriodHistory();
    window.dispatchEvent(new Event("mbg-attendance-config-updated"));
    closeDashboardPeriodModal();
    await showSuccessModal("Periode aktif direset dan disimpan di riwayat.");
  } catch (error) {
    showToast(error.message || "Periode gagal direset", "error");
  } finally {
    if (button) { button.disabled = false; button.innerHTML = original; }
  }
};
renderSidebarBrandLogo();
renderConfiguredAppIcons();

function renderSppLetters(loadError = null) {
  const tbody = document.getElementById("sppLettersTableBody");
  if (!tbody) return;
  const letters = [...(window.appState.sppLetters || [])].sort((a, b) =>
    String(b.createdAt || b.date || "").localeCompare(
      String(a.createdAt || a.date || ""),
    ),
  );
  const count = document.getElementById("sppLetterCount");
  if (count) count.textContent = `${letters.length} surat`;
  if (!window.appState.sppLettersLoaded) {
    tbody.innerHTML = `<tr><td colspan="6" class="px-5 py-10 text-center text-sky-700"><i class="fa-solid fa-spinner fa-spin mr-2"></i>Memuat surat tersimpan...</td></tr>`;
    return;
  }
  if (loadError) {
    const message =
      loadError.code === "permission-denied"
        ? "Akses ditolak. Publikasikan Firestore Rules terbaru yang mengizinkan koleksi payment_letters, lalu muat ulang halaman."
        : `Surat gagal dimuat (${loadError.code || "Firestore"}): ${loadError.message || "terjadi kesalahan"}`;
    tbody.innerHTML = `<tr><td colspan="6" class="px-5 py-10 text-center text-rose-600">${escapeHtml(message)}</td></tr>`;
    return;
  }
  if (!letters.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="px-5 py-10 text-center text-slate-400">Belum ada surat yang disimpan.</td></tr>`;
    return;
  }
  tbody.innerHTML = letters
    .map((letter) => {
      const letterId = encodeURIComponent(String(letter.id));
      if (letter.type === "salary_receipt") {
        const amount = Number(letter.amount || 0);
        return `<tr class="border-t border-slate-100 hover:bg-slate-50"><td class="whitespace-nowrap px-5 py-3.5">${escapeHtml(formatLetterDate(letter.date || "-"))}</td><td class="px-5 py-3.5 font-semibold text-slate-700">${escapeHtml(letter.number || "-")}</td><td class="max-w-xs px-5 py-3.5"><span class="line-clamp-2">Kuitansi Gaji - ${escapeHtml(letter.recipientName || "")}</span></td><td class="whitespace-nowrap px-5 py-3.5 text-right font-bold text-slate-700">${formatRupiah(amount)}</td><td class="px-5 py-3.5">${escapeHtml(letter.createdByName || letter.createdByEmail || "-")}</td><td class="whitespace-nowrap px-5 py-3.5 text-right"><button type="button" onclick="openSavedOutgoingLetter(decodeURIComponent('${letterId}'))" class="rounded-lg bg-sky-50 px-2.5 py-2 font-semibold text-sky-700" title="Buka kuitansi"><i class="fa-regular fa-eye"></i></button><button type="button" onclick="deleteSavedOutgoingLetter(decodeURIComponent('${letterId}'))" class="ml-1 rounded-lg bg-rose-50 px-2.5 py-2 font-semibold text-rose-600" title="Hapus kuitansi"><i class="fa-solid fa-trash-can"></i></button></td></tr>`;
      }
      if (letter.type === "surat_keluar" || letter.type === "bast_ompreng") {
        const typeLabel = letter.type === "bast_ompreng" ? "Berita Acara Penerimaan Paket Makanan" : "Surat Keluar";
        const subject = letter.type === "bast_ompreng" ? `BAST Ompreng MBG${letter.quantity ? ` - ${letter.quantity} ${letter.unit || "buah"}` : ""}` : (letter.subject || "Surat Keluar");
        return `<tr class="border-t border-slate-100 hover:bg-slate-50"><td class="whitespace-nowrap px-5 py-3.5">${escapeHtml(formatLetterDate(letter.date || "-"))}</td><td class="px-5 py-3.5 font-semibold text-slate-700">${escapeHtml(letter.number || "-")}</td><td class="max-w-xs px-5 py-3.5"><span title="${escapeHtml(typeLabel)}" class="line-clamp-2">${escapeHtml(subject)}</span></td><td class="whitespace-nowrap px-5 py-3.5 text-right text-slate-500">—</td><td class="px-5 py-3.5">${escapeHtml(letter.createdByName || letter.createdByEmail || "-")}</td><td class="whitespace-nowrap px-5 py-3.5 text-right"><button type="button" onclick="openSavedOutgoingLetter(decodeURIComponent('${letterId}'))" class="rounded-lg bg-sky-50 px-2.5 py-2 font-semibold text-sky-700" title="Buka surat"><i class="fa-regular fa-eye"></i></button><button type="button" onclick="deleteSavedOutgoingLetter(decodeURIComponent('${letterId}'))" class="ml-1 rounded-lg bg-rose-50 px-2.5 py-2 font-semibold text-rose-600" title="Hapus surat"><i class="fa-solid fa-trash-can"></i></button></td></tr>`;
      }
      const total = Number(
        letter.total ??
          (letter.suppliers || []).reduce(
            (sum, row) => sum + Number(row.amount || 0),
            0,
          ),
      );
      const creator = letter.createdByName || letter.createdByEmail || "-";
      return `<tr class="border-t border-slate-100 hover:bg-slate-50"><td class="whitespace-nowrap px-5 py-3.5">${escapeHtml(formatLetterDate(letter.date || "-"))}</td><td class="px-5 py-3.5 font-semibold text-slate-700">${escapeHtml(letter.number || "-")}</td><td class="max-w-xs px-5 py-3.5"><span class="line-clamp-2">${escapeHtml(letter.category || "-")}</span></td><td class="whitespace-nowrap px-5 py-3.5 text-right font-bold text-slate-700">${formatRupiah(total)}</td><td class="px-5 py-3.5">${escapeHtml(creator)}</td><td class="whitespace-nowrap px-5 py-3.5 text-right"><button type="button" onclick="openSavedSppLetter(decodeURIComponent('${letterId}'))" class="rounded-lg bg-sky-50 px-2.5 py-2 font-semibold text-sky-700" title="Buka surat"><i class="fa-regular fa-eye"></i></button><button type="button" onclick="editSavedSppLetter(decodeURIComponent('${letterId}'))" class="ml-1 rounded-lg bg-amber-50 px-2.5 py-2 font-semibold text-amber-700" title="Edit surat"><i class="fa-solid fa-pen-to-square"></i></button><button type="button" onclick="deleteSavedSppLetter(decodeURIComponent('${letterId}'))" class="ml-1 rounded-lg bg-rose-50 px-2.5 py-2 font-semibold text-rose-600" title="Hapus surat"><i class="fa-solid fa-trash-can"></i></button></td></tr>`;
    })
    .join("");
}

window.openSavedSppLetter = async function (letterId) {
  const letter = (window.appState.sppLetters || []).find(
    (entry) => String(entry.id) === String(letterId),
  );
  if (!letter) return showToast("Surat tidak ditemukan", "error");
  try {
    const attachments = await loadSppAttachmentsFromDrive(letter.attachments);
    showSppPreview({ ...letter, attachments });
  } catch (error) {
    showToast(error.message || "Lampiran Google Drive gagal dimuat", "error");
  }
};

window.deleteSavedSppLetter = async function (letterId) {
  const letter = (window.appState.sppLetters || []).find(
    (entry) => String(entry.id) === String(letterId),
  );
  if (!letter || !(await showConfirmModal(`Hapus surat ${letter.number || "ini"}?`, "Ya, hapus surat")))
    return;
  try {
    await deleteDoc(doc(db, "payment_letters", String(letterId)));
    await showSuccessModal("Surat berhasil dihapus.");
  } catch (error) {
    showToast(error.message || "Surat gagal dihapus", "error");
  }
};

function buildOutgoingLetterHtml(letter, isSample = false) {
  const settings = letter.header || getSppHeaderSettings();
  const safe = (value) => escapeHtml(String(value ?? "").trim());
  const foundation = safe(settings.foundationName || "Nama Yayasan");
  const kitchen = safe(settings.kitchenName || "Nama SPPG / Dapur");
  const address = safe(settings.kitchenAddress || "Alamat SPPG");
  const phone = safe(letter.senderPhone || settings.kitchenPhone || "________________");
  const leftLogo = settings.leftLogoDataUrl || settings.foundationLogoDataUrl || "";
  const rightLogo = settings.rightLogoDataUrl || "";
  const logo = (url, alt, extra = "") => typeof url === "string" && url.startsWith("data:image/") ? `<img class="logo ${extra}" src="${safe(url)}" alt="${alt}">` : "";
  const signature = (url, alt) => typeof url === "string" && (url.startsWith("data:image/") || /^https:\/\//i.test(url)) ? `<img class="bast-signature-image" src="${safe(url)}" alt="${safe(alt)}">` : "";
  const isBast = letter.type === "bast_ompreng";
  const isPmBast = Boolean(letter.pmBast);
  const title = isBast ? "BERITA ACARA PENERIMAAN PAKET MAKANAN PROGRAM MAKAN BERGIZI" : (letter.subject || "SURAT KELUAR");
  const dateLabel = safe(formatLetterDate(letter.date));
  const quantity = Number(letter.quantity || 0);
  const recipientName = letter.recipientName || letter.to || "";
  const receivedFrom = letter.from || settings.kitchenName || kitchen;
  const contact = safe(letter.recipientPhone || "");
  const driver = safe(letter.driver || "________________________");
  const driverPhone = safe(letter.driverPhone || "________________");
  const plate = safe(letter.platNomor || "________________");
  const displayNumber = letter.autoPm ? `${safe(letter.number)}-${Number(letter.pmIndex || 1).toString().padStart(2, "0")}` : safe(letter.number || "");
  const outgoingBody = String(letter.description || "")
    .replace(/^\s*Dengan hormat,?\s*/i, "")
    .replace(/\s*Demikian surat ini kami sampaikan\.?(?:\s*Atas perhatian dan kerja samanya, kami ucapkan terima kasih\.?)?\s*$/i, "")
    .trim();
  const description = safe(outgoingBody).replace(/\r?\n/g, "<br>");
  const outgoingHeadName = safe(settings.sppHeadName || letter.signatoryOne || "Nama Kepala SPPG");
  const outgoingHeadSignature = typeof settings.sppHeadSignatureDataUrl === "string" && settings.sppHeadSignatureDataUrl.startsWith("data:image/")
    ? `<img class="outgoing-signature-image" src="${safe(settings.sppHeadSignatureDataUrl)}" alt="Tanda tangan Kepala SPPG">`
    : "";
  const outgoingHeadStamp = typeof settings.sppHeadStampDataUrl === "string" && settings.sppHeadStampDataUrl.startsWith("data:image/")
    ? `<img class="outgoing-stamp-image" src="${safe(settings.sppHeadStampDataUrl)}" alt="Cap Kepala SPPG">`
    : "";
  const outgoingSignatureLayout = getLocalSppSignatureLayout("outgoing:signature-layout");
  const outgoingSignatureEditor = !isBast ? `<script>(()=>{
    const page=document.querySelector('.page');
    const art=document.querySelector('.outgoing-signature-art');
    if(!page||!art)return;
    const saved=${JSON.stringify(outgoingSignatureLayout).replaceAll("<", "\\u003c")};
    const overlay=document.createElement('div');
    overlay.className='outgoing-editor-overlay';
    page.append(overlay);
    const hint=document.createElement('div');
    hint.className='outgoing-editor-hint';
    hint.textContent='Geser tanda tangan dan cap ke posisi yang diinginkan, lalu simpan tata letak.';
    overlay.append(hint);
    const pageRect=page.getBoundingClientRect();
    const addItem=(key,image)=>{
      if(!image)return;
      const rect=image.getBoundingClientRect();
      const defaults=key==='stamp'?{width:64,height:64}:{width:128,height:58};
      const value=saved.version>=4?saved[key]||{}:{};
      const width=Math.max(36,Number(value.width)||defaults.width);
      const height=Math.max(36,Number(value.height)||defaults.height);
      const item=document.createElement('div');
      item.className='outgoing-editor-item';item.dataset.signatureItem=key;
      item.style.cssText='left:'+((Number.isFinite(Number(value.x))&&saved.version>=4)?Number(value.x):rect.left-pageRect.left)+'px;top:'+((Number.isFinite(Number(value.y))&&saved.version>=4)?Number(value.y):rect.top-pageRect.top)+'px;width:'+width+'px;height:'+height+'px;z-index:'+(Number(value.zIndex)|| (key==='stamp'?3:2));
      image.classList.add('outgoing-editor-hidden');
      const clone=image.cloneNode(true);clone.className='outgoing-editor-image';item.append(clone);
      const handle=document.createElement('button');handle.type='button';handle.className='outgoing-editor-resize';handle.title='Tarik untuk ubah ukuran';handle.setAttribute('aria-label','Ubah ukuran '+(key==='stamp'?'cap':'tanda tangan'));item.append(handle);
      overlay.append(item);
    };
    addItem('signature',art.querySelector('.outgoing-signature-image'));
    addItem('stamp',art.querySelector('.outgoing-stamp-image'));
    const items=[...overlay.querySelectorAll('.outgoing-editor-item')];
    if(!items.length){hint.remove();return}
    const readLayout=()=>{const result={version:4};items.forEach(item=>result[item.dataset.signatureItem]={x:Math.round(parseFloat(item.style.left)||0),y:Math.round(parseFloat(item.style.top)||0),width:Math.round(item.offsetWidth),height:Math.round(item.offsetHeight),zIndex:Number(item.style.zIndex)||1});return result};
    window.getSppSignatureLayout=readLayout;
    window.sppPreviewLetterId='outgoing:signature-layout';
    const point=event=>({x:event.clientX,y:event.clientY});
    items.forEach(item=>{
      let drag=null;
      item.addEventListener('pointerdown',event=>{
        if(event.button!==0)return;
        const resize=event.target.closest('.outgoing-editor-resize');
        drag={...point(event),left:parseFloat(item.style.left)||0,top:parseFloat(item.style.top)||0,width:item.offsetWidth,height:item.offsetHeight,resize:Boolean(resize)};
        item.setPointerCapture(event.pointerId);item.classList.add('selected');event.preventDefault();
      });
      item.addEventListener('pointermove',event=>{
        if(!drag)return;const dx=event.clientX-drag.x,dy=event.clientY-drag.y;
        if(drag.resize){item.style.width=Math.max(36,drag.width+dx)+'px';item.style.height=Math.max(36,drag.height+dy)+'px'}
        else {item.style.left=Math.max(0,drag.left+dx)+'px';item.style.top=Math.max(0,drag.top+dy)+'px'}
      });
      const end=()=>{if(!drag)return;drag=null;hint.textContent='Perubahan belum disimpan. Tekan Simpan tata letak.';parent.setSppSignatureLayoutDirty?.(true)};
      item.addEventListener('pointerup',end);item.addEventListener('pointercancel',end);
    });
    parent.setSppSignatureLayoutDirty?.(false);
  })();<\/script>` : "";
  if (isBast) {
    const emblem = new URL("./assets/surat/bast-emblem.png", location.href).href;
    const sender = safe(letter.driver || "________________________");
    const senderPhone = safe(letter.driverPhone || "________________");
    const receiver = safe(recipientName || "________________________");
    const receiverPhone = safe(letter.recipientPhone || "________________");
    const headName = safe(letter.acknowledger || settings.sppHeadName || "________________________");
    const headTitle = safe(letter.acknowledgerTitle || "KA SPPG");
    const block = (returning = false) => {
      const from = returning ? receiver : sender;
      const to = returning ? sender : receiver;
      const fromPhone = returning ? receiverPhone : senderPhone;
      const toPhone = returning ? senderPhone : receiverPhone;
      const action = returning
        ? "telah diserahkan kembali alat makan sejumlah :"
        : "telah diterima paket makanan sejumlah :";
      return `<section class="bast-copy"><header class="bast-copy-heading"><img src="${safe(emblem)}" alt="Lambang Badan Gizi Nasional"><h1>BERITA ACARA PENERIMAAN PAKET MAKANAN PROGRAM MAKAN BERGIZI</h1><span></span></header><p class="bast-copy-body">Pada Hari <b>${safe(letter.dayName || "________")}</b> Tanggal <b>${dateLabel}</b> jam <u>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</u> ${action} <u>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</u> Paket Makanan Bergizi dari Satuan Pelayanan Pemenuhan Gizi (SPPG) <b>${kitchen}</b>, ${address}.</p><div class="bast-signature-layout"><div class="bast-person"><div>Yang menyerahkan <span>:</span> <b>${from}</b></div><div>Nomor Telpon <span>:</span> <b>${fromPhone}</b></div><div class="bast-blank-signature">(________________________)</div></div><div class="bast-person bast-receiver"><div>Diterima oleh <span>:</span> <b>${to}</b></div><div>Nomor Telpon <span>:</span> <b>${toPhone}</b></div><div class="bast-blank-signature">(________________________)</div></div><div class="bast-signature-head">Mengetahui:<div class="bast-head-space">${signature(settings.sppHeadSignatureDataUrl, "Tanda tangan Kepala SPPG")}</div><b><u>${headName}</u></b><div>${headTitle} ${kitchen}</div></div></div></section>`;
    };
    return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}html,body{margin:0;padding:0;color:#111;font-family:Arial,sans-serif}.page{width:210mm;height:297mm;margin:16px auto;padding:15mm 19mm;background:#fff;box-shadow:0 4px 20px #0002;display:flex;flex-direction:column;justify-content:space-between}.bast-copy{height:126mm;position:relative;padding:0 0 4mm;break-inside:avoid}.bast-copy+.bast-copy{padding-top:4mm}.bast-copy-heading{height:17mm;display:grid;grid-template-columns:23mm 1fr 23mm;align-items:center;border-bottom:1px solid #111;margin-bottom:7mm}.bast-copy-heading img{width:21mm;height:16mm;object-fit:contain}.bast-copy-heading h1{text-align:center;font-size:13pt;line-height:1.25;margin:0}.bast-copy-body{font-size:11pt;line-height:1.6;margin:0 0 7mm;text-align:justify}.bast-signature-layout{position:relative;min-height:69mm;padding-right:77mm;font-size:11pt;line-height:1.5}.bast-person{width:100%;margin:0 0 4mm}.bast-person>div:not(.bast-blank-signature){min-height:6mm;white-space:nowrap}.bast-person span{display:inline-block;width:5mm}.bast-blank-signature{margin:12mm 0 0 14mm;width:42mm;text-align:center;white-space:nowrap}.bast-receiver{margin-top:2mm}.bast-signature-head{position:absolute;right:0;top:50mm;width:72mm;height:32mm;padding:2mm;border:1px solid #111;text-align:left;font-size:11pt}.bast-head-space{height:10mm;display:flex;align-items:center}.bast-signature-image{display:block;max-width:48mm;height:10mm;object-fit:contain;object-position:left center}.bast-signature-head>b{display:block;text-align:center;font-size:10pt}.bast-signature-head>div:last-child{text-align:center;font-size:9pt}.sample{position:absolute;right:19mm;top:5mm;font-size:8pt;color:#94a3b8}@page{size:A4 portrait;margin:0}@media print{html,body{width:210mm;height:297mm;margin:0}.page{width:210mm;height:297mm;margin:0;padding:15mm 19mm;box-shadow:none}.bast-copy{height:126mm}.sample{display:none}}</style></head><body><main class="page">${isSample ? '<span class="sample">CONTOH TEMPLATE</span>' : ""}${block(false)}${block(true)}</main></body></html>`;
  }
  const bastSection = (heading, action, fromName, toName) => `<section class="bast-section"><div class="bast-subtitle">${heading}</div><p>Pada Hari <b>${safe(letter.dayName || "________")}</b> Tanggal <b>${dateLabel}</b> jam <span class="blank">________</span> ${action} sejumlah <span class="blank">________</span> paket makanan bergizi di Satuan Pelayanan Pemenuhan Gizi (SPPG) <b>${kitchen}</b>, ${address}.</p><div class="bast-parties"><div><div class="party-line"><span>Yang menyerahkan</span><b>${fromName}</b></div><div class="party-line"><span>Nomor Telepon</span><b>${heading.includes("PENERIMAAN") ? driverPhone : contact || "________________"}</b></div></div><div><div class="party-line"><span>Diterima oleh</span><b>${toName}</b></div><div class="party-line"><span>Nomor Telepon</span><b>${heading.includes("PENERIMAAN") ? contact || "________________" : driverPhone}</b></div></div></div><div class="bast-sign-grid"><div class="bast-sign">(<b>${fromName}</b>)</div><div class="bast-sign">(<b>${toName}</b>)</div><div class="bast-head">Mengetahui:${signature(settings.sppHeadSignatureDataUrl, "Kepala SPPG")}<strong>${safe(letter.acknowledger || "____________________________")}</strong><span>${safe(letter.acknowledgerTitle || "Kepala SPPG")} ${kitchen}</span></div></div></section>`;
  const bastLayout = isBast ? `<div class="bast-title">BERITA ACARA PENERIMAAN PAKET MAKANAN PROGRAM MAKAN BERGIZI</div><div class="number">Nomor: ${displayNumber}</div>${bastSection("BERITA ACARA PENERIMAAN PAKET MAKANAN", "telah diterima", driver, safe(recipientName || "________________"))}${bastSection("BERITA ACARA PENGEMBALIAN OMPreng", "telah diserahkan kembali", safe(recipientName || "________________"), driver)}` : `<div class="title">${safe(title)}</div><div class="number">Nomor: ${displayNumber}</div><p class="recipient">Kepada Yth.<br><b>${safe(recipientName || "Penerima")}</b><br>Di Tempat</p><p class="content">Dengan hormat,</p>${description ? `<p class="content">${description}</p>` : ""}<p class="content">Demikian surat ini kami sampaikan. Atas perhatian dan kerja samanya, kami ucapkan terima kasih.</p><div class="date">${safe(settings.letterPlace || settings.city || "Indralaya")}, ${dateLabel}</div><div class="signatures"><div class="signature">Hormat kami,<br>Kepala SPPG ${kitchen}<div class="outgoing-signature-art">${outgoingHeadSignature}${outgoingHeadStamp}</div><div class="name">${outgoingHeadName}</div></div><div class="signature">Mengetahui<div class="gap"></div><div class="name">${safe(letter.signatoryTwo || "Nama pihak yang mengetahui")}</div></div></div>`;
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;background:#e8edf2;color:#111;font:10.5pt/1.5 Arial,sans-serif}.page{position:relative;width:210mm;min-height:297mm;margin:16px auto;padding:18mm 19mm;background:#fff;box-shadow:0 4px 20px #0002}.kop{display:grid;grid-template-columns:22mm minmax(0,1fr) 22mm;align-items:center;gap:4mm;text-align:center;border-bottom:3px double #111;padding-bottom:10px}.kop>.logo:first-child{grid-column:1;grid-row:1;justify-self:center}.kop>.logo-right{grid-column:3;grid-row:1;justify-self:center}.logo{width:18mm;height:18mm;object-fit:contain}.koptext{grid-column:2;grid-row:1;min-width:0;text-align:center}.foundation,.kitchen{font-size:10pt;line-height:1.3;font-weight:bold;text-transform:uppercase}.address,.contact{font-size:8pt;line-height:1.25}.title{text-align:left;font-size:12pt;font-weight:bold;margin:18px 0 8px}.number{text-align:left;margin:0 0 20px;font-size:10pt}.recipient{margin:0 0 20px;line-height:1.5}.content{text-align:justify;margin:0 0 12px;line-height:1.6}.bast-title{text-align:center;font-weight:bold;font-size:9pt;margin:12px 0 15px}.bast-section{font-size:8pt;margin:0 0 13px;break-inside:avoid}.bast-subtitle{text-align:center;font-weight:bold;margin:0 0 9px}.bast-section p{margin:7px 0 9px;text-align:justify;line-height:1.45}.blank{display:inline-block;min-width:38px;border-bottom:1px solid #111;height:10px}.bast-parties{display:grid;grid-template-columns:1fr 1fr;gap:18px;margin-top:8px;line-height:1.8}.party-line{display:flex;align-items:end;gap:6px;min-height:18px;border-bottom:1px solid #111}.party-line span{flex:none}.party-line b{min-width:100px}.bast-sign-grid{display:grid;grid-template-columns:1fr 1fr 1fr;gap:14px;margin-top:5px;align-items:start;min-height:76px}.bast-sign{padding-top:46px;text-align:center}.bast-head{border:1px solid #111;height:76px;padding:5px;display:flex;flex-direction:column;align-items:flex-start}.bast-head strong{margin-top:auto;text-decoration:underline}.bast-head span{font-size:7pt}.bast-signature-image{height:25px;max-width:90px;object-fit:contain;object-position:left;margin:2px 0}.outgoing-signature-art{position:relative;width:150px;height:68px;margin:4px auto 2px}.outgoing-signature-image{position:absolute;width:128px;height:58px;left:0;top:5px;object-fit:contain}.outgoing-stamp-image{position:absolute;width:64px;height:64px;right:0;top:0;object-fit:contain;opacity:.9}.outgoing-editor-overlay{position:absolute;inset:0;z-index:20;pointer-events:none}.outgoing-editor-hint{position:absolute;right:4mm;bottom:4mm;padding:6px 9px;border:1px solid #bae6fd;border-radius:7px;background:#f0f9ff;color:#0369a1;font:8px Arial,sans-serif;pointer-events:none}.outgoing-editor-item{position:absolute;display:flex;align-items:center;justify-content:center;cursor:move;touch-action:none;user-select:none;pointer-events:auto}.outgoing-editor-image{width:100%;height:100%;object-fit:contain;pointer-events:none;mix-blend-mode:multiply}.outgoing-editor-resize{position:absolute;right:-6px;bottom:-6px;width:15px;height:15px;border:2px solid white;border-radius:50%;background:#0284c7;box-shadow:0 1px 4px #0005;cursor:nwse-resize;touch-action:none}.outgoing-editor-item.selected{outline:1px dashed #0284c7;outline-offset:3px}.outgoing-editor-hidden{visibility:hidden!important}.gap{height:48px}.name{text-decoration:underline;font-weight:bold}.date{text-align:right;margin-top:24px}.signatures{display:grid;grid-template-columns:1fr 1fr;gap:24px;text-align:center;margin-top:36px}.signature{min-height:110px}.sample{position:absolute;right:19mm;top:6mm;font-size:8pt;color:#94a3b8}@page{size:A4;margin:0}@media print{html,body{width:210mm;min-height:297mm;margin:0}.page{width:210mm;height:297mm;min-height:297mm;margin:0;padding:18mm 19mm;box-shadow:none;overflow:hidden;break-after:page;page-break-after:always}.page:last-child{break-after:auto;page-break-after:auto}.sample,.outgoing-editor-overlay{display:none!important}.outgoing-editor-hidden{visibility:visible!important}}</style></head><body><main class="page">${isSample ? '<span class="sample">CONTOH TEMPLATE</span>' : ""}<header class="kop">${logo(leftLogo, "Logo yayasan")}${rightLogo ? logo(rightLogo, "Logo SPPG", "logo-right") : ""}<div class="koptext"><div class="foundation">${foundation}</div><div class="kitchen">${kitchen}</div><div class="address">${address}</div><div class="contact">Telp. ${phone}</div></div></header>${bastLayout}</main>${outgoingSignatureEditor}</body></html>`;
}
function buildSalaryReceiptHtml(receipt, isSample = false) {
  const settings = receipt.header || getSppHeaderSettings();
  const safe = (value) => escapeHtml(String(value ?? "").trim());
  const foundation = safe(settings.foundationName || "Nama Yayasan");
  const kitchen = safe(settings.kitchenName || "Nama SPPG / Dapur");
  const address = safe(settings.kitchenAddress || "Alamat SPPG");
  const leftLogo = settings.leftLogoDataUrl || settings.foundationLogoDataUrl || "";
  const rightLogo = settings.rightLogoDataUrl || settings.kitchenLogoDataUrl || "";
  const logo = (url, alt, extra = "") => typeof url === "string" && url.startsWith("data:image/") ? `<img class="logo ${extra}" src="${safe(url)}" alt="${alt}">` : "";
  const amount = Number(receipt.amount || 0);
  const amountText = amount.toLocaleString("id-ID");
  const amountWords = terbilangRupiah(amount);
  const dateLabel = safe(formatLetterDate(receipt.date));
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;background:#e8edf2;color:#111;font:11pt/1.55 Arial,sans-serif}.page{position:relative;width:210mm;min-height:297mm;margin:16px auto;padding:20mm;background:#fff;box-shadow:0 4px 20px #0002}.kop{display:flex;align-items:center;justify-content:center;gap:12px;text-align:center;border-bottom:3px double #111;padding-bottom:10px}.logo{width:65px;height:65px;object-fit:contain}.logo-right{order:3}.koptext{flex:1}.foundation,.kitchen{font-weight:bold;text-transform:uppercase}.address{font-size:9pt}.title{text-align:center;font-size:14pt;font-weight:bold;text-decoration:underline;margin:24px 0 4px}.number{text-align:center;margin-bottom:30px}.line{margin:22px 0}.amount-box{border:1px solid #111;padding:14px;text-align:center;font-size:16pt;font-weight:bold;margin:18px 0}.signatures{display:grid;grid-template-columns:1fr 1fr;gap:36px;text-align:center;margin-top:60px}.signature{min-height:130px}.gap{height:72px}.name{font-weight:bold;text-decoration:underline}.date{text-align:right;margin-top:30px}.sample{position:absolute;right:20mm;top:7mm;font-size:8pt;color:#94a3b8}@page{size:A4;margin:0}@media print{body{background:#fff}.page{width:210mm;min-height:297mm;margin:0;box-shadow:none}.sample{display:none}}</style></head><body><main class="page">${isSample ? '<span class="sample">CONTOH TEMPLATE</span>' : ""}<header class="kop">${logo(leftLogo, "Logo yayasan")}${logo(rightLogo, "Logo SPPG", "logo-right")}<div class="koptext"><div class="foundation">${foundation}</div><div class="kitchen">${kitchen}</div><div class="address">${address}</div></div></header><div class="title">KUITANSI</div><div class="number">Nomor: ${safe(receipt.number || "")}</div><p class="line">Sudah terima dari: <b>${kitchen}</b></p><p class="line">Uang sejumlah:</p><div class="amount-box">Rp ${amountText}</div><p class="line"><i>(${safe(amountWords)})</i></p><p class="line">Untuk pembayaran gaji periode <b>${safe(receipt.period)}</b> kepada <b>${safe(receipt.recipientName)}</b>${receipt.position ? `, jabatan ${safe(receipt.position)}` : ""}.</p>${receipt.description ? `<p class="line">Keterangan: ${safe(receipt.description)}</p>` : ""}<p class="date">${safe(settings.kitchenAddress || kitchen)}, ${dateLabel}</p><div class="signatures"><div class="signature">Yang Membayar<div class="gap"></div><div class="name">${safe(receipt.payerName)}</div></div><div class="signature">Yang Menerima<div class="gap"></div><div class="name">${safe(receipt.recipientSignature || receipt.recipientName)}</div></div></div></main></body></html>`;
}

window.openSalaryReceiptForm = function () {
  const form = document.querySelector("#salaryReceiptModal form");
  form?.reset();
  document.getElementById("salaryReceiptDate").value = getLocalDateString();
  salaryReceiptDraftRef = createPaymentLetterDraft("salary_receipt").ref;
  document.getElementById("salaryReceiptNumber").value =
    getPaymentLetterNumber("salary_receipt", salaryReceiptDraftRef);
  document.getElementById("salaryReceiptPayer").value = getSppHeaderSettings().kitchenName || "";
  const modal = document.getElementById("salaryReceiptModal");
  modal.classList.remove("hidden");
  modal.classList.add("flex");
};

window.closeSalaryReceiptForm = function () {
  const modal = document.getElementById("salaryReceiptModal");
  modal?.classList.add("hidden");
  modal?.classList.remove("flex");
  salaryReceiptDraftRef = null;
};

window.saveSalaryReceipt = async function (event) {
  event.preventDefault();
  if (!canEditOperationalData()) return showToast("Role Anda tidak dapat mengubah kuitansi", "error");
  if (!salaryReceiptDraftRef)
    salaryReceiptDraftRef = createPaymentLetterDraft("salary_receipt").ref;
  document.getElementById("salaryReceiptNumber").value =
    getPaymentLetterNumber("salary_receipt", salaryReceiptDraftRef);
  const data = {
    type: "salary_receipt",
    number: getPaymentLetterNumber("salary_receipt", salaryReceiptDraftRef),
    date: document.getElementById("salaryReceiptDate").value,
    recipientName: document.getElementById("salaryReceiptName").value.trim(),
    position: document.getElementById("salaryReceiptPosition").value.trim(),
    period: document.getElementById("salaryReceiptPeriod").value.trim(),
    amount: Number(document.getElementById("salaryReceiptAmount").value),
    description: document.getElementById("salaryReceiptDescription").value.trim(),
    payerName: document.getElementById("salaryReceiptPayer").value.trim(),
    recipientSignature: document.getElementById("salaryReceiptReceiver").value.trim(),
    header: { ...getSppHeaderSettings() },
    createdAt: new Date().toISOString(),
    createdByEmail: window.appState.user?.email || "",
    createdByName: window.appState.user?.displayName || window.appState.user?.email || "",
  };
  const button = document.querySelector("#salaryReceiptModal form button[type='submit']");
  setButtonLoading(button, true, "Menyimpan...");
  try {
    const receiptRef = salaryReceiptDraftRef;
    await setDoc(receiptRef, data);
    const savedReceipt = { ...data, id: receiptRef.id };
    window.appState.sppLetters = [...(window.appState.sppLetters || []), savedReceipt];
    window.appState.sppLettersLoaded = true;
    renderSppLetters();
    window.closeSalaryReceiptForm();
    showOutgoingLetterPreview(savedReceipt);
    showToast("Kuitansi penerimaan gaji berhasil disimpan", "success");
  } catch (error) {
    showToast(error.message || "Kuitansi gagal disimpan", "error");
  } finally {
    setButtonLoading(button, false);
  }
};

window.previewSalaryReceiptTemplate = function () {
  showOutgoingLetterPreview({
    type: "salary_receipt",
    number: "001/KWT/SPPG/2026",
    date: getLocalDateString(),
    recipientName: "Nama Penerima Gaji",
    position: "Jabatan",
    period: "Desember 2026",
    amount: 3500000,
    description: "Pembayaran gaji bulanan",
    payerName: "Bendahara SPPG",
    recipientSignature: "Nama Penerima Gaji",
    header: { ...getSppHeaderSettings() },
    isSample: true,
  }, true);
};

window.openOutgoingLetterForm = function (type = "surat_keluar") {
  const form = document.querySelector("#outgoingLetterModal form");
  form?.reset();
  outgoingLetterDraftRef = createPaymentLetterDraft(type).ref;
  document.getElementById("outgoingLetterId").value = "";
  document.getElementById("outgoingLetterType").value = type;
  document.getElementById("outgoingLetterNumber").value =
    getPaymentLetterNumber(type, outgoingLetterDraftRef);
  document.getElementById("outgoingLetterDate").value = getLocalDateString();
  document.getElementById("outgoingFrom").value = getSppHeaderSettings().kitchenName || "";
  document.getElementById("outgoingTo").value = "";
  document.getElementById("bastOmprengQuantity").value = "";
  document.getElementById("bastOmprengUnit").value = "buah";
  document.getElementById("bastOmprengCondition").value = "Baik dan lengkap";
  document.getElementById("outgoingSignatoryOne").value = "";
  document.getElementById("outgoingSignatoryTwo").value = "";
  window.updateOutgoingLetterForm();
  const modal = document.getElementById("outgoingLetterModal");
  modal.classList.remove("hidden");
  modal.classList.add("flex");
};

window.updateOutgoingLetterForm = function () {
  const type = document.getElementById("outgoingLetterType")?.value || "surat_keluar";
  const isBast = type === "bast_ompreng";
  if (outgoingLetterDraftRef)
    document.getElementById("outgoingLetterNumber").value =
      getPaymentLetterNumber(type, outgoingLetterDraftRef);
  const quantity = document.getElementById("bastOmprengQuantity");
  const field = document.getElementById("bastQuantityField");
  field?.classList.toggle("hidden", !isBast);
  if (quantity) {
    quantity.required = isBast;
    quantity.disabled = !isBast;
  }
  document.getElementById("outgoingLetterFormTitle").textContent = isBast ? "Buat Berita Acara Penerimaan Paket Makanan" : "Buat Surat Keluar";
  document.getElementById("outgoingFromLabel").textContent = isBast ? "Pihak yang menyerahkan" : "Pengirim";
  document.getElementById("outgoingToLabel").textContent = isBast ? "Pihak yang menerima" : "Penerima";
  document.getElementById("outgoingSignatoryOneLabel").textContent = isBast ? "Nama pihak yang menyerahkan" : "Nama penandatangan";
  document.getElementById("outgoingSignatoryTwoLabel").textContent = isBast ? "Nama pihak yang menerima" : "Jabatan / pihak yang mengetahui";
};

window.closeOutgoingLetterForm = function () {
  const modal = document.getElementById("outgoingLetterModal");
  modal?.classList.add("hidden");
  modal?.classList.remove("flex");
  outgoingLetterDraftRef = null;
};

window.saveOutgoingLetter = async function (event) {
  event.preventDefault();
  if (!canEditOperationalData()) return showToast("Role Anda tidak dapat mengubah surat", "error");
  const type = document.getElementById("outgoingLetterType").value;
  if (!outgoingLetterDraftRef)
    outgoingLetterDraftRef = createPaymentLetterDraft(type).ref;
  document.getElementById("outgoingLetterNumber").value =
    getPaymentLetterNumber(type, outgoingLetterDraftRef);
  const data = {
    type,
    number: getPaymentLetterNumber(type, outgoingLetterDraftRef),
    date: document.getElementById("outgoingLetterDate").value,
    from: document.getElementById("outgoingFrom").value.trim(),
    to: document.getElementById("outgoingTo").value.trim(),
    subject: type === "bast_ompreng" ? "Berita Acara Penerimaan Paket Makanan" : "Surat Keluar",
    description: document.getElementById("outgoingDescription").value.trim(),
    signatoryOne: document.getElementById("outgoingSignatoryOne").value.trim(),
    signatoryTwo: document.getElementById("outgoingSignatoryTwo").value.trim(),
    header: { ...getSppHeaderSettings() },
    createdAt: new Date().toISOString(),
    createdByEmail: window.appState.user?.email || "",
    createdByName: window.appState.user?.displayName || window.appState.user?.email || "",
  };
  if (type === "bast_ompreng") {
    data.quantity = Number(document.getElementById("bastOmprengQuantity").value);
    data.unit = document.getElementById("bastOmprengUnit").value.trim() || "buah";
    data.condition = document.getElementById("bastOmprengCondition").value.trim() || "Baik dan lengkap";
  }
  const button = document.querySelector("#outgoingLetterModal form button[type='submit']");
  setButtonLoading(button, true, "Menyimpan...");
  try {
    const letterRef = outgoingLetterDraftRef;
    await setDoc(letterRef, data);
    const savedLetter = { ...data, id: letterRef.id };
    window.appState.sppLetters = [...(window.appState.sppLetters || []), savedLetter];
    window.appState.sppLettersLoaded = true;
    renderSppLetters();
    window.closeOutgoingLetterForm();
    showOutgoingLetterPreview(savedLetter);
    showToast("Surat keluar berhasil disimpan", "success");
  } catch (error) {
    showToast(error.message || "Surat keluar gagal disimpan", "error");
  } finally {
    setButtonLoading(button, false);
  }
};

function showOutgoingLetterPreview(letter) {
  setBastPreviewDateControlVisible(false);
  window.setSppSignatureLayoutDirty?.(false);
  const modal = document.getElementById("sppPreviewModal");
  const previewFrame = document.getElementById("sppPreviewFrame");
  if (!modal || !previewFrame) return;
  document.getElementById("sppPreviewTitle").textContent = letter.type === "bast_ompreng" ? (letter.isSample ? "Contoh Template BAST Ompreng" : "Pratinjau Berita Acara Penerimaan Paket Makanan") : letter.type === "salary_receipt" ? (letter.isSample ? "Contoh Template Kuitansi Penerimaan Gaji" : "Pratinjau Kuitansi Penerimaan Gaji") : letter.isSample ? "Contoh Template Surat Keluar" : "Pratinjau Surat Keluar";
  previewFrame.dataset.bastReady = "true";
  previewFrame.srcdoc = letter.type === "salary_receipt" ? buildSalaryReceiptHtml(letter, Boolean(letter.isSample)) : buildOutgoingLetterHtml(letter, Boolean(letter.isSample));
  modal.classList.remove("hidden");
  modal.classList.add("flex");
}

window.previewOutgoingLetterTemplate = function (type = "surat_keluar") {
  const isBast = type === "bast_ompreng";
  const settings = getSppHeaderSettings();
  showOutgoingLetterPreview({
    type,
    number: getNextSppLetterNumberPreview(getLocalDateString()),
    date: getLocalDateString(),
    from: isBast ? "SPPG Contoh" : "SPPG Contoh",
    to: isBast ? "Sekolah Contoh" : "Instansi Tujuan",
    subject: isBast ? "Berita Acara Penerimaan Paket Makanan" : "SURAT KELUAR",
    description: isBast
      ? "Ompreng diterima dalam kondisi baik dan lengkap."
      : "Melalui surat ini kami menyampaikan maksud dan tujuan surat kepada pihak yang dituju.",
    quantity: 100,
    unit: "buah",
    condition: "Diterima",
    pmBast: isBast,
    driver: "Nama Driver",
    driverPhone: "08xxxxxxxxxx",
    platNomor: "B 1234 ABC",
    recipientPhone: "08xxxxxxxxxx",
    senderPhone: settings.kitchenPhone || "08xxxxxxxxxx",
    dayName: new Intl.DateTimeFormat("id-ID", { weekday: "long" }).format(new Date()),
    acknowledger: settings.sppHeadName || "Nama Kepala SPPG",
    acknowledgerTitle: "Kepala SPPG",
    signatoryOne: "(Nama pihak pertama)",
    signatoryTwo: "(Nama pihak kedua)",
    header: { ...getSppHeaderSettings() },
    isSample: true,
  }, true);
};

function getActivePmForOmprengBast() {
  return (window.appState.pms || []).filter((pm) =>
    (pm.status || "Aktif") === "Aktif" && ["SD", "TK", "SMP", "SMA", "B3"].includes(pm.jenis),
  );
}

function setBastPreviewDateControlVisible(visible) {
  const control = document.getElementById("bastPreviewDateControl");
  if (!control) return;
  control.classList.toggle("hidden", !visible);
  control.style.display = visible ? "flex" : "";
}

function renderActivePmBastPreview(pms, isPrint = false) {
  const settings = getSppHeaderSettings();
  const dateInput = document.getElementById("bastPreviewDate");
  if (dateInput && !dateInput.value) dateInput.value = getLocalDateString();
  const date = dateInput?.value || getLocalDateString();
  const modal = document.getElementById("sppPreviewModal");
  const previewFrame = document.getElementById("sppPreviewFrame");
  if (!modal || !previewFrame) return;
  setBastPreviewDateControlVisible(true);
  document.getElementById("sppPreviewTitle").textContent = `BAST Ompreng | ${pms.length} PM Aktif | ${isPrint ? "Siap Cetak" : "Pratinjau Semua"}`;
  previewFrame.dataset.bastReady = "false";
  const records = pms.map((pm) => ({
    date,
    name: pm.nama || pm.lokasi || "Penerima Manfaat",
    driver: pm.driver || "",
    driverPhone: pm.driverPhone || "",
    plate: pm.platNomor || "",
  }));
  const templateUrl = new URL("./assets/surat/BERITA%20ACARA%20MBG.pdf", location.href).href;
  const helperUrl = new URL("./assets/surat/bast-pdf-preview.js?v=85", location.href).href;
  const payload = JSON.stringify({
    records,
    settings: {
      kitchenName: settings.kitchenName || "SPPG",
      kitchenPhone: settings.kitchenPhone || "",
      sppHeadName: settings.sppHeadName || "",
      sppHeadTitle: settings.sppHeadTitle || "Kepala SPPG",
      sppHeadSignatureDataUrl: settings.sppHeadSignatureDataUrl || "",
    },
    templateUrl,
    emblemUrl: new URL("./assets/surat/bast-emblem-square.png", location.href).href,
    fontUrls: {
      regular: new URL("./assets/fonts/Carlito-Regular.ttf", location.href).href,
      bold: new URL("./assets/fonts/Carlito-Bold.ttf", location.href).href,
    },
    autoPrint: isPrint,
  }).replaceAll("<", "\\u003c");
  previewFrame.onload = null;
  const previousPdfUrl = previewFrame.dataset.bastPdfUrl;
  if (previousPdfUrl) URL.revokeObjectURL(previousPdfUrl);
  previewFrame.dataset.bastPdfUrl = "";
  previewFrame.srcdoc = `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pratinjau PDF BAST</title><style>html,body{margin:0;min-height:100%;background:#f1f5f9;font:14px Arial,sans-serif}.loading{display:flex;min-height:80vh;align-items:center;justify-content:center;gap:10px;padding:24px;text-align:center;color:#334155}.loading:before{content:"";width:18px;height:18px;border-radius:50%;border:3px solid #cbd5e1;border-top-color:#0369a1;animation:spin .8s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}.loading.error:before{display:none}</style></head><body><div id="bastLoading" class="loading">Menyiapkan pratinjau PDF...</div><script src="https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js" onload="window.bastPdfLibReady=true" onerror="window.bastPdfLibReady=false"><\/script><script src="https://cdn.jsdelivr.net/npm/@pdf-lib/fontkit@1.1.1/dist/fontkit.umd.min.js" onload="window.bastFontkitReady=true" onerror="window.bastFontkitReady=false"><\/script><script src="${helperUrl}" onerror="window.bastHelperReady=false"><\/script><script>const payload=${payload};const loading=document.getElementById('bastLoading');if(window.bastPdfLibReady===false||window.bastFontkitReady===false){loading.classList.add('error');loading.textContent='Pustaka PDF atau font gagal dimuat. Periksa koneksi internet.';parent.showToast?.('Pustaka PDF atau font gagal dimuat','error');}else if(typeof PDFLib==='undefined'||typeof fontkit==='undefined'||typeof window.renderBastPdfPreview!=='function'){setTimeout(()=>{if(typeof PDFLib==='undefined'||typeof fontkit==='undefined'||typeof window.renderBastPdfPreview!=='function'){loading.classList.add('error');loading.textContent='Pratinjau PDF gagal dimuat.';parent.showToast?.('Pratinjau PDF gagal dimuat','error');}},3000);}else{window.renderBastPdfPreview(payload,PDFLib,fontkit,loading).then(pdf=>parent.showBastPdfPreview(pdf,payload.autoPrint)).catch(error=>{loading.classList.add('error');loading.textContent='Gagal mengisi PDF BAST: '+error.message;parent.showToast?.('PDF BAST gagal dibuat: '+error.message,'error');});}<\/script></body></html>`;
  modal.classList.remove("hidden");
  modal.classList.add("flex");
}

window.showBastPdfPreview = function (pdfBlob, autoPrint = false) {
  const previewFrame = document.getElementById("sppPreviewFrame");
  if (!previewFrame) return;
  const previousPdfUrl = previewFrame.dataset.bastPdfUrl;
  if (previousPdfUrl) URL.revokeObjectURL(previousPdfUrl);
  const pdfUrl = URL.createObjectURL(pdfBlob);
  previewFrame.dataset.bastPdfUrl = pdfUrl;
  previewFrame.dataset.bastReady = "false";
  let autoPrintStarted = false;
  const markPdfReady = () => {
    previewFrame.onload = null;
    previewFrame.dataset.bastReady = "true";
    if (autoPrint && !autoPrintStarted) {
      autoPrintStarted = true;
      setTimeout(() => previewFrame.contentWindow?.print(), 700);
    }
  };
  previewFrame.onload = markPdfReady;
  previewFrame.removeAttribute("srcdoc");
  previewFrame.src = pdfUrl;
  previewFrame.dataset.bastReady = "true";
  setTimeout(markPdfReady, 2000);
};
window.previewActivePmBast = function () {
  if (!window.appState.pmsLoaded) return showToast("Data penerima manfaat masih dimuat", "error");
  const pms = getActivePmForOmprengBast();
  if (!pms.length) return showToast("Belum ada sekolah atau B3 aktif", "error");
  renderActivePmBastPreview(pms);
};

window.printActivePmBast = function () {
  if (!window.appState.pmsLoaded) return showToast("Data penerima manfaat masih dimuat", "error");
  const pms = getActivePmForOmprengBast();
  if (!pms.length) return showToast("Belum ada sekolah atau B3 aktif", "error");
  renderActivePmBastPreview(pms, true);
};

function updateActivePmBastCount() {
  const count = document.getElementById("bastActivePmCount");
  if (!count) return;
  if (!window.appState.pmsLoaded) {
    count.textContent = "Memuat PM aktif...";
    return;
  }
  count.textContent = `${getActivePmForOmprengBast().length} PM aktif`;
}

window.openSavedOutgoingLetter = function (letterId) {
  const letter = (window.appState.sppLetters || []).find((entry) => String(entry.id) === String(letterId));
  if (letter) showOutgoingLetterPreview(letter);
};

window.deleteSavedOutgoingLetter = async function (letterId) {
  if (!canEditOperationalData()) return showToast("Role Anda tidak dapat menghapus surat", "error");
  const letter = (window.appState.sppLetters || []).find((entry) => String(entry.id) === String(letterId));
  if (!letter || !(await showConfirmModal(`Hapus ${letter.type === "bast_ompreng" ? "BAST Ompreng" : "surat keluar"} nomor ${letter.number}?`, "Ya, hapus surat"))) return;
  try {
    await deleteDoc(doc(db, "payment_letters", String(letterId)));
    window.appState.sppLetters = (window.appState.sppLetters || []).filter((entry) => String(entry.id) !== String(letterId));
    renderSppLetters();
    await showSuccessModal("Surat berhasil dihapus.");
  } catch (error) {
    showToast(error.message || "Surat gagal dihapus", "error");
  }
};

function terbilangRupiah(value) {
  const number = Math.floor(Number(value) || 0);
  if (number === 0) return "nol rupiah";
  const belowTwenty = [
    "",
    "satu",
    "dua",
    "tiga",
    "empat",
    "lima",
    "enam",
    "tujuh",
    "delapan",
    "sembilan",
    "sepuluh",
    "sebelas",
  ];
  const words = (n) => {
    if (n < 12) return belowTwenty[n];
    if (n < 20) return `${words(n - 10)} belas`;
    if (n < 100)
      return `${words(Math.floor(n / 10))} puluh${n % 10 ? ` ${words(n % 10)}` : ""}`;
    if (n < 200) return `seratus${n % 100 ? ` ${words(n - 100)}` : ""}`;
    if (n < 1000)
      return `${words(Math.floor(n / 100))} ratus${n % 100 ? ` ${words(n % 100)}` : ""}`;
    if (n < 2000) return `seribu${n % 1000 ? ` ${words(n - 1000)}` : ""}`;
    if (n < 1_000_000)
      return `${words(Math.floor(n / 1000))} ribu${n % 1000 ? ` ${words(n % 1000)}` : ""}`;
    if (n < 1_000_000_000)
      return `${words(Math.floor(n / 1_000_000))} juta${n % 1_000_000 ? ` ${words(n % 1_000_000)}` : ""}`;
    if (n < 1_000_000_000_000)
      return `${words(Math.floor(n / 1_000_000_000))} miliar${n % 1_000_000_000 ? ` ${words(n % 1_000_000_000)}` : ""}`;
    return `${words(Math.floor(n / 1_000_000_000_000))} triliun${n % 1_000_000_000_000 ? ` ${words(n % 1_000_000_000_000)}` : ""}`;
  };
  return `${words(number).replace(/\s+/g, " ").trim()} rupiah`;
}

function formatLetterDate(value) {
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString("id-ID", {
        day: "numeric",
        month: "long",
        year: "numeric",
      });
}

function getSppItemCategory() {
  return document.getElementById("sppItemCategory")?.value === "operasional"
    ? "operasional"
    : "bahan_baku";
}

function getSppItems(category = getSppItemCategory()) {
  return category === "operasional"
    ? window.appState.barangOperasional || []
    : window.appState.barang || [];
}

function getSppDefaultSupplier(item, masterItem) {
  const suppliers = window.appState.suppliers || [];
  const supplierId = masterItem?.supplierId || item?.supplierId || "";
  const supplierById = suppliers.find(
    (supplier) => String(supplier.id) === String(supplierId),
  );
  if (supplierById) return supplierById;

  const supplierName = String(
    masterItem?.supplierName || item?.supplierName || "",
  )
    .trim()
    .toLocaleLowerCase("id-ID");
  return supplierName
    ? suppliers.find(
        (supplier) =>
          String(supplier.nama || "")
            .trim()
            .toLocaleLowerCase("id-ID") === supplierName,
      ) || null
    : null;
}

function areSppItemsLoaded(category = getSppItemCategory()) {
  return category === "operasional"
    ? window.appState.barangOperasionalLoaded
    : window.appState.barangLoaded;
}

window.setSppItemCategory = function (category) {
  if (!["bahan_baku", "operasional"].includes(category)) return;
  const categorySelect = document.getElementById("sppItemCategory");
  if (categorySelect) categorySelect.value = category;
  document.querySelectorAll("#sppSupplierRows tr").forEach((row) => {
    const itemSelect = row.querySelector(".spp-item-select");
    if (itemSelect) itemSelect.value = "";
    [
      ".spp-item-name",
      ".spp-item-quantity",
      ".spp-item-unit",
      ".spp-item-price",
      ".spp-item-amount",
    ].forEach((selector) => {
      const input = row.querySelector(selector);
      if (input) input.value = "";
    });
    const unitLabel = row.querySelector(".spp-item-unit-label");
    if (unitLabel) unitLabel.textContent = "";
  });
  window.refreshSppDatabaseOptions();
  window.loadSppDatabaseProductPhotos();
  window.updateSppPaymentTotal();
};

window.refreshSppDatabaseOptions = function (row = null) {
  const suppliers = window.appState.suppliers || [];
  const rows = row
    ? [row.matches?.("tr") ? row : row.closest?.("tr")].filter(Boolean)
    : [...(document.querySelectorAll("#sppSupplierRows tr") || [])];
  const safeOption = (value) => escapeHtml(String(value ?? ""));
  const category = getSppItemCategory();
  const categoryLabel =
    category === "operasional" ? "operasional" : "bahan baku";
  const sourceItems = getSppItems(category);
  const sourceLoaded = areSppItemsLoaded(category);
  rows.forEach((entry) => {
    const itemDate = entry.querySelector(".spp-item-date")?.value || "";
    const items = sourceItems.filter(
      (item) => itemDate && String(item.tanggal || "") === itemDate,
    );
    const itemSelect = entry.querySelector(".spp-item-select");
    const supplierSelect = entry.querySelector(".spp-item-supplier-select");
    if (itemSelect) {
      const selectedId = itemSelect.value;
      const placeholder = !sourceLoaded
        ? `Memuat barang ${categoryLabel}...`
        : category === "operasional" && window.appState.barangOperasionalError
          ? "Akses data operasional ditolak"
          : !itemDate
            ? "Pilih tanggal barang terlebih dahulu"
            : !items.length
              ? `Tidak ada barang ${categoryLabel} pada tanggal ini`
              : "Pilih barang";
      itemSelect.innerHTML = `<option value="">${placeholder}</option>${items.map((item) => `<option value="${safeOption(item.id)}">${safeOption(item.nama || item.name || "Barang")}  -  ${safeOption(item.satuan || "")}</option>`).join("")}`;
      if (items.some((item) => String(item.id) === selectedId))
        itemSelect.value = selectedId;
      else itemSelect.value = "";
    }
    if (supplierSelect) {
      const selectedId = supplierSelect.value;
      const placeholder = !window.appState.suppliersLoaded
        ? "Memuat supplier dari database..."
        : suppliers.length
          ? "Pilih supplier"
          : "Belum ada data supplier";
      supplierSelect.innerHTML = `<option value="">${placeholder}</option>${suppliers.map((supplier) => `<option value="${safeOption(supplier.id)}">${safeOption(supplier.nama || "Supplier")}</option>`).join("")}`;
      if (suppliers.some((supplier) => String(supplier.id) === selectedId))
        supplierSelect.value = selectedId;
      else supplierSelect.value = "";
      window.selectSppDatabaseSupplier(supplierSelect);
    }
    if (itemSelect) window.selectSppDatabaseItem(itemSelect);
  });
};

window.selectSppDatabaseItem = function (select) {
  const row = select.closest("tr");
  const selectedItemId = String(select.value || "");
  const previousItemId = select.dataset.selectedItemId || "";
  const itemChanged = previousItemId !== selectedItemId;
  select.dataset.selectedItemId = selectedItemId;
  const item = getSppItems().find(
    (entry) => String(entry.id) === selectedItemId,
  );
  const itemName = String(item?.nama || item?.name || "")
    .trim()
    .toLocaleLowerCase("id-ID");
  const masterItem =
    (window.appState.masterBarang || []).find(
      (entry) => String(entry.id) === String(item?.masterItemId || ""),
    ) ||
    (item
      ? (window.appState.masterBarang || []).find(
          (entry) =>
            entry.kategori === getSppItemCategory() &&
            String(entry.nama || "")
              .trim()
              .toLocaleLowerCase("id-ID") === itemName,
        )
      : null);
  const nameInput = row?.querySelector(".spp-item-name");
  if (nameInput) nameInput.value = item ? item.nama || item.name || "" : "";
  const quantityInput = row?.querySelector(".spp-item-quantity");
  const unitInput = row?.querySelector(".spp-item-unit");
  const unitLabel = row?.querySelector(".spp-item-unit-label");
  const priceInput = row?.querySelector(".spp-item-price");
  const receivedQuantity = item ? getItemReceivedQuantity(item) : 0;
  const billableQuantity = item
    ? receivedQuantity > 0
      ? receivedQuantity
      : Number(item.kebutuhan || 0)
    : 0;
  if (quantityInput) quantityInput.value = item ? billableQuantity : "";
  if (unitInput) unitInput.value = item?.satuan || "";
  if (unitLabel) unitLabel.textContent = item?.satuan || "";
  if (priceInput)
    priceInput.value = item ? formatRupiah(Number(item.harga || 0)) : "";
  const supplierSelect = row?.querySelector(".spp-item-supplier-select");
  const defaultSupplier = getSppDefaultSupplier(item, masterItem);
  if (
    supplierSelect &&
    defaultSupplier &&
    (itemChanged || !supplierSelect.value)
  ) {
    if (supplierSelect.options?.[0])
      supplierSelect.options[0].textContent = "Pilih supplier";
    supplierSelect.value = String(defaultSupplier.id);
    window.selectSppDatabaseSupplier(supplierSelect);
  } else if (supplierSelect && (!item || itemChanged)) {
    supplierSelect.value = "";
    window.selectSppDatabaseSupplier(supplierSelect);
    if (itemChanged && supplierSelect.options?.[0]) {
      supplierSelect.options[0].textContent = masterItem?.supplierId
        ? "Supplier default tidak ditemukan"
        : "Atur supplier default di Master Barang";
    }
  }
  window.calculateSppRowTotal(row);
};

window.calculateSppRowTotal = function (row) {
  if (!row) return 0;
  const quantity = Number(row.querySelector(".spp-item-quantity")?.value || 0);
  const price = parseSppMoney(row.querySelector(".spp-item-price")?.value);
  const amountInput = row.querySelector(".spp-item-amount");
  const total = quantity * price;
  if (amountInput) amountInput.value = total > 0 ? formatRupiah(total) : "";
  window.updateSppPaymentTotal();
  return total;
};

window.selectSppDatabaseSupplier = function (select) {
  const row = select.closest("tr");
  const supplier = (window.appState.suppliers || []).find(
    (entry) => String(entry.id) === String(select.value),
  );
  const nameInput = row?.querySelector(".spp-item-supplier");
  const accountInput = row?.querySelector(".spp-item-account");
  const bankInput = row?.querySelector(".spp-item-bank");
  if (nameInput) nameInput.value = supplier?.nama || "";
  if (nameInput)
    nameInput.placeholder = supplier
      ? ""
      : "Atur supplier default di Master Barang";
  if (accountInput) accountInput.value = supplier?.noRekening || "";
  if (bankInput) bankInput.value = supplier?.namaBank || "";
};

window.addSppSupplierRow = function (initial = {}) {
  const tbody = document.getElementById("sppSupplierRows");
  if (!tbody) return;
  const row = document.createElement("tr");
  row.className = "border-t border-slate-100";
  row.innerHTML =
    '<td class="p-2"><input class="spp-item-date hidden" type="hidden"/><input class="spp-item-date-picker mb-1 w-full rounded-lg border border-slate-200 px-2 py-2 text-[10px]" type="date" aria-label="Tanggal barang" onchange="setSppItemDate(this)"/><select class="spp-item-select mb-1 w-full rounded-lg border border-slate-200 px-2 py-2" onchange="selectSppDatabaseItem(this)"><option value="">Pilih tanggal barang terlebih dahulu</option></select><input class="spp-item-name w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-2 text-[10px]" maxlength="140" placeholder="Nama barang" readonly/></td><td class="p-2"><input class="spp-item-quantity w-20 rounded-lg border border-slate-200 bg-slate-50 px-2 py-2" type="number" min="0" step="any" placeholder="Qty" readonly/><small class="spp-item-unit-label ml-1 text-slate-500"></small><input class="spp-item-unit hidden" type="text"/></td><td class="p-2"><input class="spp-item-price w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-2" type="text" inputmode="numeric" placeholder="Harga" readonly/></td><td class="p-2"><input class="spp-item-amount w-full rounded-lg border border-slate-200 bg-sky-50 px-2 py-2 font-bold" type="text" placeholder="Total" readonly/></td><td class="p-2"><input class="spp-item-account w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-2" maxlength="80" placeholder="Otomatis dari supplier default" readonly/></td><td class="p-2"><input class="spp-item-bank w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-2" maxlength="100" placeholder="Otomatis dari supplier default" readonly/></td><td class="p-2"><select class="spp-item-supplier-select hidden" tabindex="-1" aria-hidden="true" onchange="selectSppDatabaseSupplier(this)"><option value="">Memuat supplier dari database...</option></select><input class="spp-item-supplier w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-2 text-[10px]" maxlength="140" placeholder="Atur supplier default di Master Barang" readonly/></td><td class="p-2"><button type="button" class="spp-remove-row rounded-lg bg-rose-50 px-2 py-2 text-rose-600" aria-label="Hapus baris"><i class="fa-solid fa-trash-can"></i></button></td>';
  row.querySelector(".spp-item-date").value =
    initial.itemDate ||
    document.getElementById("sppBulkItemDate")?.value ||
    document.getElementById("sppLetterDate")?.value ||
    getLocalDateString();
  row.querySelector(".spp-item-date-picker").value =
    row.querySelector(".spp-item-date").value;
  row.querySelector(".spp-item-name").value = initial.itemName || "";
  row.querySelector(".spp-item-amount").value =
    initial.amount != null ? formatRupiah(initial.amount) : "";
  row.querySelector(".spp-item-account").value = initial.accountNumber || "";
  row.querySelector(".spp-item-bank").value = initial.bankName || "";
  row.querySelector(".spp-item-supplier").value = initial.supplierName || "";
  row.querySelector(".spp-remove-row").addEventListener("click", () => {
    if (tbody.children.length === 1) {
      row.querySelectorAll("input, select").forEach((input) => {
        input.value = "";
      });
      window.selectSppDatabaseItem(row.querySelector(".spp-item-select"));
      window.selectSppDatabaseSupplier(
        row.querySelector(".spp-item-supplier-select"),
      );
    } else row.remove();
    window.updateSppPaymentTotal();
  });
  tbody.appendChild(row);
  window.refreshSppDatabaseOptions(row);
  const itemSelect = row.querySelector(".spp-item-select");
  if (initial.itemId && itemSelect) {
    if (
      ![...itemSelect.options].some(
        (option) => option.value === String(initial.itemId),
      )
    ) {
      itemSelect.add(
        new Option(
          `${initial.itemName || "Barang tersimpan"} - ${initial.unit || ""}`,
          String(initial.itemId),
        ),
      );
    }
    itemSelect.value = String(initial.itemId);
    window.selectSppDatabaseItem(itemSelect);
    row.querySelector(".spp-item-name").value = initial.itemName || "";
    row.querySelector(".spp-item-quantity").value = initial.quantity ?? "";
    row.querySelector(".spp-item-unit").value = initial.unit || "";
    row.querySelector(".spp-item-unit-label").textContent = initial.unit || "";
    row.querySelector(".spp-item-price").value =
      initial.unitPrice != null ? formatRupiah(initial.unitPrice) : "";
    row.querySelector(".spp-item-amount").value =
      initial.amount != null ? formatRupiah(initial.amount) : "";
  }
  const supplierSelect = row.querySelector(".spp-item-supplier-select");
  if (initial.supplierId && supplierSelect) {
    if (
      ![...supplierSelect.options].some(
        (option) => option.value === String(initial.supplierId),
      )
    ) {
      supplierSelect.add(
        new Option(
          initial.supplierName || "Supplier tersimpan",
          String(initial.supplierId),
        ),
      );
    }
    supplierSelect.value = String(initial.supplierId);
    window.selectSppDatabaseSupplier(supplierSelect);
  }
  row.querySelector(".spp-item-account").value = initial.accountNumber || "";
  row.querySelector(".spp-item-bank").value = initial.bankName || "";
  row.querySelector(".spp-item-supplier").value = initial.supplierName || "";
  if (initial.itemId) window.calculateSppRowTotal(row);
  else window.updateSppPaymentTotal();
  return row;
};

window.setSppItemDate = function (input) {
  const row = input.closest("tr");
  const dateInput = row?.querySelector(".spp-item-date");
  if (dateInput) dateInput.value = input.value;
  const itemSelect = row?.querySelector(".spp-item-select");
  if (itemSelect) {
    itemSelect.value = "";
    window.refreshSppDatabaseOptions(row);
  }
  const name = row?.querySelector(".spp-item-name");
  const quantity = row?.querySelector(".spp-item-quantity");
  const price = row?.querySelector(".spp-item-price");
  const amount = row?.querySelector(".spp-item-amount");
  const unit = row?.querySelector(".spp-item-unit-label");
  if (name) name.value = "";
  if (quantity) quantity.value = "";
  if (price) price.value = "";
  if (amount) amount.value = "";
  if (unit) unit.textContent = "";
  window.updateSppPaymentTotal();
};

window.addAllSppItemsForDate = function (button) {
  const category = getSppItemCategory();
  const categoryLabel =
    category === "operasional" ? "operasional" : "bahan baku";
  const sourceRow = button.closest("tr");
  const date =
    document.getElementById("sppBulkItemDate")?.value ||
    sourceRow?.querySelector(".spp-item-date")?.value ||
    "";
  if (!date) return showToast("Pilih tanggal barang terlebih dahulu", "error");
  if (!areSppItemsLoaded(category))
    return showToast(`Data barang ${categoryLabel} masih dimuat`, "info");
  if (category === "operasional" && window.appState.barangOperasionalError)
    return showToast(window.appState.barangOperasionalError, "error");
  const items = getSppItems(category).filter(
    (item) => String(item.tanggal || "") === date,
  );
  if (!items.length)
    return showToast(
      `Tidak ada barang ${categoryLabel} pada tanggal tersebut`,
      "info",
    );

  const existingRows = [...document.querySelectorAll("#sppSupplierRows tr")];
  const alreadyAdded = new Set(
    existingRows
      .filter((row) => row.querySelector(".spp-item-date")?.value === date)
      .map((row) => row.querySelector(".spp-item-select")?.value)
      .filter(Boolean),
  );
  const pendingItems = items.filter(
    (item) => !alreadyAdded.has(String(item.id)),
  );
  if (!pendingItems.length)
    return showToast("Semua barang pada tanggal ini sudah ditambahkan", "info");

  let reusableRow =
    existingRows.find(
      (row) =>
        !row.querySelector(".spp-item-select")?.value &&
        !row.querySelector(".spp-item-supplier-select")?.value,
    ) || null;
  if (
    reusableRow &&
    (reusableRow.querySelector(".spp-item-select")?.value ||
      reusableRow.querySelector(".spp-item-supplier-select")?.value)
  )
    reusableRow = null;
  pendingItems.forEach((item) => {
    const row = reusableRow || window.addSppSupplierRow({ itemDate: date });
    reusableRow = null;
    const dateInput = row.querySelector(".spp-item-date");
    if (dateInput) dateInput.value = date;
    const datePicker = row.querySelector(".spp-item-date-picker");
    if (datePicker) datePicker.value = date;
    window.refreshSppDatabaseOptions(row);
    const itemSelect = row.querySelector(".spp-item-select");
    if (itemSelect) {
      itemSelect.value = String(item.id);
      window.selectSppDatabaseItem(itemSelect);
    }
  });
  window.updateSppPaymentTotal();
  showToast(
    `${pendingItems.length} barang ${categoryLabel} berhasil ditambahkan. Supplier default terisi otomatis dari Master Barang jika tersedia; pilih supplier untuk barang lainnya.`,
    "success",
  );
};

window.updateSppPaymentTotal = function () {
  const amount = [
    ...(document.querySelectorAll(".spp-item-amount") || []),
  ].reduce((sum, input) => sum + parseSppMoney(input.value), 0);
  const output = document.getElementById("sppTotalAmount");
  if (output) output.textContent = `Rp ${amount.toLocaleString("id-ID")}`;
  return amount;
};

function parseSppMoney(value) {
  const digits = String(value ?? "").replace(/[^\d-]/g, "");
  return Number(digits) || 0;
}

function normalizeSppAttachments(attachments) {
  const makeSheets = (photos, layout, allowShortLast = false) => {
    const sheets = [];
    for (let start = 0; start < photos.length; start += layout) {
      const pagePhotos = photos.slice(start, start + layout);
      sheets.push({
        layout: allowShortLast ? pagePhotos.length : layout,
        photos: pagePhotos,
      });
    }
    return sheets;
  };
  if (Array.isArray(attachments))
    return { productLayouts: makeSheets(attachments, 1), invoicePhotos: [] };
  const oldPhotos = Array.isArray(attachments?.productPhotos)
    ? attachments.productPhotos
    : [];
  const productLayouts = Array.isArray(attachments?.productLayouts)
    ? attachments.productLayouts.flatMap((group) =>
        makeSheets(
          Array.isArray(group?.photos) ? group.photos : [],
          Math.min(6, Math.max(1, Number(group?.layout) || 1)),
        ),
      )
    : makeSheets(
        oldPhotos,
        Math.min(6, Math.max(1, Number(attachments?.productPhotoLayout) || 1)),
        true,
      );
  return {
    productLayouts,
    invoicePhotos: Array.isArray(attachments?.invoicePhotos)
      ? attachments.invoicePhotos
      : [],
  };
}

function renderSppAttachmentPreviews() {
  const productPreview = document.getElementById("sppProductPhotoPreviews");
  const productStatus = document.getElementById("sppProductPhotoStatus");
  if (productPreview)
    productPreview.innerHTML = sppProductPhotoLayouts
      .map(
        (group, groupIndex) =>
          `<section class="col-span-full rounded-lg border border-sky-100 bg-sky-50/50 p-2"><div class="mb-2 flex items-center justify-between gap-2"><span class="text-[10px] font-bold text-sky-800">Lembar ${groupIndex + 1} - layout ${group.layout} foto - ${group.photos.length}/${group.layout}</span><button type="button" onclick="removeSppProductLayout(${groupIndex})" class="text-[10px] font-semibold text-rose-600">Hapus lembar</button></div><div class="grid grid-cols-2 gap-2 sm:grid-cols-3">${group.photos.map((photo, photoIndex) => `<figure class="relative overflow-hidden rounded-lg border border-slate-200 bg-white"><img src="${escapeHtml(photo.dataUrl || "")}" alt="${escapeHtml(photo.name || "Lampiran")}" class="h-24 w-full object-cover"><figcaption class="truncate p-1.5 pr-7 text-[9px] text-slate-500">${escapeHtml(photo.name || "Lampiran")}</figcaption><button type="button" onclick="removeSppAttachment('product', ${groupIndex}, ${photoIndex})" aria-label="Hapus ${escapeHtml(photo.name || "foto")}" class="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-white/95 text-rose-600 shadow"><i class="fa-solid fa-xmark"></i></button></figure>`).join("")}</div></section>`,
      )
      .join("");
  const productCount = sppProductPhotoLayouts.reduce(
    (sum, group) => sum + group.photos.length,
    0,
  );
  if (productStatus)
    productStatus.textContent = sppProductPhotoLayouts.length
      ? `${sppProductPhotoLayouts.length} lembar foto barang (${productCount} foto).`
      : "Belum ada lembar foto barang.";
  const renderGroup = (photos, kind, previewId, statusId) => {
    const preview = document.getElementById(previewId);
    const status = document.getElementById(statusId);
    if (preview)
      preview.innerHTML = photos
        .map(
          (photo, index) =>
            `<figure class="relative overflow-hidden rounded-lg border border-slate-200"><img src="${escapeHtml(photo.dataUrl || "")}" alt="${escapeHtml(photo.name || "Lampiran")}" class="h-24 w-full object-cover"><figcaption class="truncate p-1.5 pr-7 text-[9px] text-slate-500">${escapeHtml(photo.name || "Lampiran")}</figcaption><button type="button" onclick="removeSppAttachment('${kind}', ${index})" aria-label="Hapus ${escapeHtml(photo.name || "foto")}" class="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-white/95 text-rose-600 shadow"><i class="fa-solid fa-xmark"></i></button></figure>`,
        )
        .join("");
    if (status)
      status.textContent = photos.length
        ? `${photos.length} foto nota - ${photos.length} halaman.`
        : "Belum ada foto nota.";
  };
  renderGroup(
    sppInvoicePhotos,
    "invoice",
    "sppInvoicePhotoPreviews",
    "sppInvoicePhotoStatus",
  );
}

window.setSppProductPhotoLayout = function (value) {
  sppProductPhotoLayout = Math.min(6, Math.max(1, Number(value) || 1));
};

window.addSppProductPhotoLayout = function () {
  const layout = Math.min(
    6,
    Math.max(
      1,
      Number(document.getElementById("sppProductPhotoLayout")?.value) || 1,
    ),
  );
  sppProductPhotoLayout = layout;
  const incomplete = sppProductPhotoLayouts.find(
    (group) => group.photos.length < group.layout,
  );
  if (incomplete) {
    showToast(
      `Lengkapi lembar layout ${incomplete.layout} terlebih dahulu (${incomplete.photos.length}/${incomplete.layout} foto)`,
      "info",
    );
    return;
  }
  sppProductPhotoLayouts.push({ layout, photos: [] });
  renderSppAttachmentPreviews();
};

window.removeSppProductLayout = function (layoutIndex) {
  sppProductPhotoLayouts.splice(layoutIndex, 1);
  renderSppAttachmentPreviews();
};

window.removeSppAttachment = function (kind, groupIndex, photoIndex) {
  if (kind === "invoice") sppInvoicePhotos.splice(groupIndex, 1);
  else {
    const group = sppProductPhotoLayouts[groupIndex];
    group?.photos.splice(photoIndex, 1);
    if (group && !group.photos.length)
      sppProductPhotoLayouts.splice(groupIndex, 1);
  }
  renderSppAttachmentPreviews();
};

window.clearSppAttachments = function (kind) {
  if (kind === "invoice") sppInvoicePhotos = [];
  else sppProductPhotoLayouts = [];
  renderSppAttachmentPreviews();
};

function getSppPhotoDate(value) {
  if (!value) return "";
  const text = String(value);
  const isoDate = text.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
  if (isoDate) return isoDate;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "" : getLocalDateString(parsed);
}

window.loadSppDatabaseProductPhotos = async function () {
  const dateInput = document.getElementById("sppProductPhotoDate");
  const list = document.getElementById("sppDatabaseProductPhotoList");
  const status = document.getElementById("sppDatabaseProductPhotoStatus");
  if (!dateInput || !list || !status) return;
  const selectedDate = dateInput.value;
  const loadVersion = ++sppDatabasePhotoLoadVersion;
  list.innerHTML = "";
  if (!selectedDate) {
    sppDatabaseProductPhotos = [];
    status.textContent = "Pilih tanggal untuk mencari foto penerimaan barang.";
    return;
  }

  const category = getSppItemCategory();
  const categoryLabel =
    category === "operasional" ? "operasional" : "bahan baku";
  if (!areSppItemsLoaded(category)) {
    status.textContent = `Memuat barang ${categoryLabel} dari database...`;
    return;
  }
  if (category === "operasional" && window.appState.barangOperasionalError) {
    status.textContent = window.appState.barangOperasionalError;
    return;
  }
  const items = getSppItems(category).filter((item) => {
    const matchingArrival = (
      Array.isArray(item.arrivalHistory) ? item.arrivalHistory : []
    ).some(
      (arrival) =>
        getSppPhotoDate(arrival.receivedAt || arrival.recordedAt) ===
        selectedDate,
    );
    return (
      getSppPhotoDate(item.tanggal || item.date) === selectedDate ||
      matchingArrival
    );
  });
  status.innerHTML =
    '<i class="fa-solid fa-spinner fa-spin mr-1"></i>Memuat foto dari database...';
  const photos = await Promise.all(
    items.map(async (item) => {
      const matchingArrivals = (
        Array.isArray(item.arrivalHistory) ? item.arrivalHistory : []
      )
        .filter(
          (entry) =>
            getSppPhotoDate(entry.receivedAt || entry.recordedAt) ===
            selectedDate,
        )
        .sort((a, b) =>
          String(b.recordedAt || b.receivedAt || "").localeCompare(
            String(a.recordedAt || a.receivedAt || ""),
          ),
        );
      const arrival =
        matchingArrivals[0] ||
        (getSppPhotoDate(item.tanggal || item.date) === selectedDate
          ? getLatestArrival(item)
          : null);
      let dataUrl =
        arrival?.photoDataUrl ||
        (arrival?.photoId
          ? window.appState?.arrivalPhotoCache?.[arrival.photoId]
          : "") ||
        arrival?.photoUrl ||
        item.fotoPenerimaan ||
        item.foto ||
        item.fotoUrl ||
        item.imageUrl ||
        (!arrival?.photoId ? item.img : "") ||
        "";
      if (!dataUrl && arrival?.photoId) {
        try {
          const snapshot = await getDoc(
            doc(db, "barang_arrival_photos", String(arrival.photoId)),
          );
          const photoData = snapshot.exists() ? snapshot.data() : null;
          dataUrl =
            photoData?.dataUrl ||
            photoData?.base64 ||
            photoData?.foto ||
            photoData?.image ||
            "";
          if (!dataUrl && photoData?.driveFileId)
            dataUrl = await downloadDriveImageDataUrl(photoData.driveFileId);
          if (dataUrl) {
            window.appState.arrivalPhotoCache ||= {};
            window.appState.arrivalPhotoCache[arrival.photoId] = dataUrl;
          }
        } catch (error) {
          console.warn("Foto penerimaan tidak dapat dimuat:", error);
        }
      }
      if (
        !dataUrl ||
        (!/^data:image\//i.test(dataUrl) && !/^https?:\/\//i.test(dataUrl))
      )
        return null;
      return {
        key: `${item.id || item.nama || item.name}-${arrival?.photoId || "item"}`,
        name: item.nama || item.name || "Foto barang",
        dataUrl,
        date: selectedDate,
        detail:
          `${item.satuan || item.unit || ""}${arrival?.jumlah ? ` - ${arrival.jumlah} ${item.satuan || item.unit || ""}` : ""}`.trim(),
      };
    }),
  );
  if (
    loadVersion !== sppDatabasePhotoLoadVersion ||
    dateInput.value !== selectedDate
  )
    return;
  sppDatabaseProductPhotos = photos.filter(Boolean);
  if (!sppDatabaseProductPhotos.length) {
    status.textContent = items.length
      ? "Tidak ada foto penerimaan tersimpan untuk tanggal ini."
      : `Tidak ada barang ${categoryLabel} di database pada tanggal ini.`;
    return;
  }
  status.textContent = `${sppDatabaseProductPhotos.length} foto ditemukan. Pilih foto yang ingin dilampirkan.`;
  list.innerHTML = sppDatabaseProductPhotos
    .map(
      (photo, index) =>
        `<label class="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 p-2 hover:border-sky-300"><input type="checkbox" class="spp-db-product-photo h-4 w-4 accent-sky-700" value="${index}"><img src="${escapeHtml(photo.dataUrl)}" alt="${escapeHtml(photo.name)}" class="h-14 w-14 rounded-md object-cover"><span class="min-w-0 flex-1"><span class="block truncate text-[10px] font-semibold text-slate-700">${escapeHtml(photo.name)}</span><span class="block text-[9px] text-slate-500">${escapeHtml(photo.date)}${photo.detail ? ` - ${escapeHtml(photo.detail)}` : ""}</span></span></label>`,
    )
    .join("");
};

window.addSelectedSppDatabaseProductPhotos = function () {
  const selected = [
    ...document.querySelectorAll(".spp-db-product-photo:checked"),
  ]
    .map((input) => sppDatabaseProductPhotos[Number(input.value)])
    .filter(Boolean);
  if (!selected.length)
    return showToast("Pilih setidaknya satu foto barang", "info");
  const layout = sppProductPhotoLayout;
  let cursor = 0;
  while (cursor < selected.length) {
    let targetGroup = sppProductPhotoLayouts.find(
      (group) => group.photos.length < group.layout,
    );
    if (!targetGroup) {
      targetGroup = { layout, photos: [] };
      sppProductPhotoLayouts.push(targetGroup);
    }
    const room = targetGroup.layout - targetGroup.photos.length;
    const batch = selected.slice(cursor, cursor + room);
    targetGroup.photos.push(
      ...batch.map((photo) => ({ name: photo.name, dataUrl: photo.dataUrl })),
    );
    cursor += batch.length;
  }
  renderSppAttachmentPreviews();
  document
    .querySelectorAll(".spp-db-product-photo:checked")
    .forEach((input) => {
      input.checked = false;
    });
};

window.prepareSppAttachments = async function (event, kind = "product") {
  const files = [...(event.target.files || [])];
  const status = document.getElementById(
    kind === "invoice" ? "sppInvoicePhotoStatus" : "sppProductPhotoStatus",
  );
  if (
    files.some(
      (file) => !["image/jpeg", "image/png", "image/webp"].includes(file.type),
    )
  ) {
    event.target.value = "";
    if (status) status.textContent = "Format foto harus JPG, PNG, atau WebP.";
    return showToast("Pilih foto dengan format JPG, PNG, atau WebP", "error");
  }
  if (kind === "invoice" && files.length > 8 - sppInvoicePhotos.length) {
    event.target.value = "";
    if (status) status.textContent = "Maksimal 8 foto nota.";
    return showToast("Maksimal 8 foto nota", "error");
  }
  if (status)
    status.innerHTML =
      '<i class="fa-solid fa-spinner fa-spin mr-1"></i>Memuat foto asli...';
  try {
    const originalPhotos = [];
    for (const file of files) {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error("Foto gagal dibaca."));
        reader.readAsDataURL(file);
      });
      originalPhotos.push({ name: file.name, dataUrl });
    }
    if (kind === "invoice") sppInvoicePhotos.push(...originalPhotos);
    else {
      const layout = sppProductPhotoLayout;
      let cursor = 0;
      while (cursor < originalPhotos.length) {
        let targetGroup = sppProductPhotoLayouts.find(
          (group) => group.photos.length < group.layout,
        );
        if (!targetGroup) {
          targetGroup = { layout, photos: [] };
          sppProductPhotoLayouts.push(targetGroup);
        }
        const room = targetGroup.layout - targetGroup.photos.length;
        const batch = originalPhotos.slice(cursor, cursor + room);
        targetGroup.photos.push(...batch);
        cursor += batch.length;
      }
    }
    renderSppAttachmentPreviews();
  } catch (error) {
    if (status)
      status.textContent = error.message || "Foto lampiran gagal diproses.";
    showToast(error.message || "Foto lampiran gagal diproses", "error");
  } finally {
    event.target.value = "";
  }
};

function readBlobAsDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Foto dari Google Drive gagal dibaca."));
    reader.readAsDataURL(blob);
  });
}

function getSppAttachmentPhotos(attachments) {
  return [
    ...(attachments.productLayouts || []).flatMap((group) => group.photos || []),
    ...(attachments.invoicePhotos || []),
  ];
}

async function getSppDriveAccessToken() {
  return authorizeGoogleDrive();
}

async function verifySppDriveFolder(accessToken, folderId = SPP_DRIVE_FOLDER_ID) {
  const response = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?supportsAllDrives=true&fields=id,name,mimeType,capabilities(canAddChildren)`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  const result = await response.json().catch(() => ({}));
  if (response.status === 401) clearDriveToken();
  const driveError = String(result.error?.message || "");
  const driveReason = String(
    result.error?.errors?.[0]?.reason || result.error?.status || "",
  );
  const connectedEmail = window.appState.user?.email || "akun Google aplikasi";
  if (
    /has not been used|is disabled|SERVICE_DISABLED|accessNotConfigured/i.test(
      `${driveError} ${driveReason}`,
    )
  )
    throw new Error(
      "Google Drive API belum aktif untuk project aplikasi. Aktifkan Google Drive API di Google Cloud Console, lalu coba lagi.",
    );
  if (/insufficientAuthenticationScopes/i.test(driveReason))
    throw new Error(
      `Izin OAuth aplikasi belum mencakup akses Google Drive. Keluar lalu masuk kembali dengan akun ${connectedEmail} dan setujui izin Drive.`,
    );
  if ([403, 404].includes(response.status)) {
    throw new Error(
      `Google Drive menolak folder tujuan (HTTP ${response.status}; ${driveReason || driveError || "tanpa detail"}). Pastikan folder dibagikan ke ${connectedEmail} sebagai Editor dan login ulang agar izin Drive diperbarui.`,
    );
  }
  if (!response.ok)
    throw new Error(
      result.error?.message ||
        "Folder Google Drive tidak dapat diakses. Pastikan akun Google yang tersambung memiliki akses Editor ke folder tersebut.",
    );
  if (
    result.mimeType !== "application/vnd.google-apps.folder" ||
    result.capabilities?.canAddChildren === false
  )
    throw new Error(
      "Akun Google yang tersambung tidak memiliki izin untuk menambahkan foto ke folder tujuan.",
    );
}

function uploadDriveBlobWithProgress(url, blob, accessToken, mimeType, method = "PUT", onProgress = () => {}) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open(method, url);
    request.setRequestHeader("Authorization", `Bearer ${accessToken}`);
    request.setRequestHeader("Content-Type", mimeType || blob.type || "application/octet-stream");
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
    };
    request.onload = () => {
      let result = {};
      try { result = JSON.parse(request.responseText || "{}"); } catch {}
      if (request.status === 401) clearDriveToken();
      if (request.status < 200 || request.status >= 300) {
        reject(new Error(result.error?.message || "Upload foto ke Google Drive gagal."));
        return;
      }
      onProgress(100);
      resolve(result);
    };
    request.onerror = () => reject(new Error("Koneksi terputus saat mengunggah foto ke Google Drive."));
    request.onabort = () => reject(new Error("Upload foto dibatalkan."));
    request.send(blob);
  });
}

async function uploadSppPhotoToDrive(photo, accessToken, options = {}) {
  const dataUrl = String(photo.dataUrl || "");
  if (photo.driveFileId) return photo;
  let sourceResponse;
  const sourceDriveId = dataUrl.match(
    /^https?:\/\/(?:drive|docs)\.google\.com\/(?:file\/d\/|open\?id=|uc\?.*?\bid=)([^/?&]+)/i,
  )?.[1];
  if (sourceDriveId) {
    sourceResponse = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(sourceDriveId)}?alt=media`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
  } else if (/^(?:data:image\/|https?:\/\/)/i.test(dataUrl)) {
    sourceResponse = await fetch(dataUrl);
  } else {
    return photo;
  }
  if (sourceResponse.status === 401) clearDriveToken();
  if (!sourceResponse.ok)
    throw new Error(
      `Foto "${photo.name || "lampiran"}" tidak dapat dibaca untuk dipindahkan ke Google Drive.`,
    );
  const blob = await sourceResponse.blob();
  if (!blob.type.startsWith("image/"))
    throw new Error(
      `File "${photo.name || "lampiran"}" bukan gambar yang dapat diunggah.`,
    );
  const mimeType = blob.type || "image/jpeg";
  const metadata = {
    name: options.name || photo.name || `foto-spp-${Date.now()}.jpg`,
    mimeType,
    parents: [options.folderId || SPP_DRIVE_FOLDER_ID],
    description: options.description || "Lampiran foto Surat Permintaan Pembayaran SPPG",
  };
  const initiate = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id,name,mimeType,size,webViewLink",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": mimeType,
        "X-Upload-Content-Length": String(blob.size),
      },
      body: JSON.stringify(metadata),
    },
  );
  const initiateResult = await initiate.json().catch(() => ({}));
  if (initiate.status === 401) clearDriveToken();
  if (!initiate.ok)
    throw new Error(
      initiateResult.error?.message ||
        "Google Drive gagal menyiapkan upload foto.",
    );
  const uploadUrl = initiate.headers.get("Location");
  if (!uploadUrl)
    throw new Error("Google Drive tidak mengembalikan alamat upload foto.");

  const driveFile = options.onUploadProgress
    ? await uploadDriveBlobWithProgress(uploadUrl, blob, accessToken, mimeType, "PUT", options.onUploadProgress)
    : await (async () => {
      const uploadResponse = await fetch(uploadUrl, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": mimeType,
        },
        body: blob,
      });
      const result = await uploadResponse.json().catch(() => ({}));
      if (uploadResponse.status === 401) clearDriveToken();
      if (!uploadResponse.ok) throw new Error(result.error?.message || "Upload foto asli ke Google Drive gagal.");
      return result;
    })();
  if (!driveFile.id)
    throw new Error("Google Drive tidak mengembalikan ID file foto.");

  return {
    name: photo.name || driveFile.name,
    driveFileId: driveFile.id,
    driveUrl:
      driveFile.webViewLink ||
      `https://drive.google.com/file/d/${encodeURIComponent(driveFile.id)}/view`,
    mimeType: driveFile.mimeType || mimeType,
    size: Number(driveFile.size) || blob.size,
    driveFolderId: options.folderId || SPP_DRIVE_FOLDER_ID,
  };
}

async function downloadDriveImageDataUrl(fileId) {
  const id = String(fileId || "").trim();
  if (!id) return "";
  const accessToken = await getSppDriveAccessToken();
  const response = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (response.status === 401) clearDriveToken();
  if (!response.ok) throw new Error("Foto barang tidak dapat dimuat dari Google Drive.");
  const blob = await response.blob();
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Foto barang gagal dibaca."));
    reader.readAsDataURL(blob);
  });
}

function buildMenuPortionPhotoName(menuName, date, portion) {
  const safePart = (value) => String(value || "")
    .normalize("NFKC")
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);
  return `${safePart(menuName) || "Menu"} - ${safePart(date) || "Tanpa tanggal"} - Porsi ${portion}.jpg`;
}

async function saveMenuPortionPhotoToDrive(value, existingFileId, accessToken, menuName, date, portion) {
  const url = String(value || "");
  if (!url || !url.startsWith("data:image/")) return null;
  const photo = await uploadSppPhotoToDrive({ dataUrl: url }, accessToken, {
    folderId: MENU_PORTION_DRIVE_FOLDER_ID,
    name: buildMenuPortionPhotoName(menuName, date, portion),
    description: `Foto menu ${menuName}, tanggal ${date}, porsi ${portion.toLowerCase()}`,
  });
  return {
    ...photo,
    imageUrl: `https://drive.google.com/thumbnail?id=${encodeURIComponent(photo.driveFileId)}&sz=w1600`,
  };
}

async function saveSppAttachmentsToDrive(attachments, onProgress, uploadedIds) {
  const normalized = normalizeSppAttachments(attachments);
  const photosToUpload = getSppAttachmentPhotos(normalized).filter(
    (photo) =>
      !photo.driveFileId &&
      /^(?:data:image\/|https?:\/\/)/i.test(String(photo.dataUrl || "")),
  );
  const accessToken = photosToUpload.length
    ? await getSppDriveAccessToken()
    : "";
  if (accessToken) await verifySppDriveFolder(accessToken);
  let completed = 0;
  const uploadPhotos = async (photos) => {
    const result = [];
    for (const photo of photos) {
      if (photo.driveFileId) {
        const { dataUrl, ...savedPhoto } = photo;
        result.push(savedPhoto);
      } else {
        const savedPhoto = await uploadSppPhotoToDrive(photo, accessToken);
        if (savedPhoto.driveFileId)
          uploadedIds.push(savedPhoto.driveFileId);
        result.push(savedPhoto);
        completed += 1;
        onProgress?.(completed, photosToUpload.length);
      }
    }
    return result;
  };
  const productLayouts = [];
  for (const group of normalized.productLayouts) {
    productLayouts.push({
      ...group,
      photos: await uploadPhotos(group.photos || []),
    });
  }
  return {
    productLayouts,
    invoicePhotos: await uploadPhotos(normalized.invoicePhotos),
  };
}

async function loadSppAttachmentsFromDrive(attachments) {
  const normalized = normalizeSppAttachments(attachments);
  const drivePhotos = getSppAttachmentPhotos(normalized).filter(
    (photo) =>
      photo.driveFileId &&
      !/^data:image\//i.test(String(photo.dataUrl || "")),
  );
  if (!drivePhotos.length) return normalized;

  const accessToken = await getSppDriveAccessToken();
  const loadPhotos = async (photos) =>
    Promise.all(
      photos.map(async (photo) => {
        if (
          !photo.driveFileId ||
          /^data:image\//i.test(String(photo.dataUrl || ""))
        )
          return photo;
        const response = await fetch(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(photo.driveFileId)}?alt=media`,
          { headers: { Authorization: `Bearer ${accessToken}` } },
        );
        if (response.status === 401) clearDriveToken();
        if (!response.ok) {
          const result = await response.json().catch(() => ({}));
          throw new Error(
            result.error?.message ||
              `Foto "${photo.name || "lampiran"}" tidak dapat dibuka dari Google Drive.`,
          );
        }
        return {
          ...photo,
          dataUrl: await readBlobAsDataUrl(await response.blob()),
        };
      }),
    );
  const productLayouts = [];
  for (const group of normalized.productLayouts) {
    productLayouts.push({
      ...group,
      photos: await loadPhotos(group.photos || []),
    });
  }
  return {
    productLayouts,
    invoicePhotos: await loadPhotos(normalized.invoicePhotos),
  };
}

async function trashSppDriveFiles(fileIds, accessToken) {
  const failures = [];
  for (const fileId of fileIds) {
    try {
      const response = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`,
        {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ trashed: true }),
        },
      );
      if (response.status === 401) clearDriveToken();
      if (!response.ok) failures.push(fileId);
    } catch (error) {
      console.error("Gagal membersihkan foto SPP di Google Drive:", error);
      failures.push(fileId);
    }
  }
  return failures;
}

function showSppPreview(data, isSample = false) {
  setBastPreviewDateControlVisible(false);
  const settings = { ...getSppHeaderSettings(), ...(data.header || {}) };
  const previewFrame = document.getElementById("sppPreviewFrame");
  if (previewFrame) previewFrame.dataset.bastReady = "true";
  const safe = (value) => escapeHtml(String(value ?? "").trim());
  const resolveSignerName = (value, settingsKey, fallback) => {
    const isPlaceholder = (name) => !name || /^(?:nama\b|_+$)/i.test(name.trim());
    const suppliedName = String(value || "").trim();
    if (!isPlaceholder(suppliedName)) return suppliedName;
    const configuredName = String(settings[settingsKey] || "").trim();
    return isPlaceholder(configuredName) ? fallback : configuredName;
  };
  const picSignerName = resolveSignerName(data.picName, "sppPicName", "Nama PIC SPPG");
  const accountantSignerName = resolveSignerName(data.accountantName, "sppAccountantName", "Nama Akuntan");
  const headSignerName = resolveSignerName(data.headName, "sppHeadName", "Nama Kepala SPPG");
  const signatureImage = (key, label) => {
    const source = settings[key];
    return typeof source === "string" && source.startsWith("data:image/")
      ? `<img class="signature-image" src="${safe(source)}" alt="Tanda tangan ${safe(label)}">`
      : '<div class="gap"></div>';
  };
  const localSignatureLayout = getLocalSppSignatureLayout(data.id);
  const savedSignatureLayout = localSignatureLayout.version >= 2
    ? localSignatureLayout
    : data.signatureLayout?.version >= 2
      ? data.signatureLayout
      : {};
  const signatureLayout = {
    ...savedSignatureLayout,
    version: 4,
    ...(savedSignatureLayout.version === 2 && savedSignatureLayout.signature
      ? { signature: { ...savedSignatureLayout.signature, height: Math.min(Number(savedSignatureLayout.signature.height) || 54, 54) } }
      : {}),
    ...(savedSignatureLayout.stamp && Number(savedSignatureLayout.version) < 4
      ? { stamp: { ...savedSignatureLayout.stamp, width: 132, height: 132 } }
      : {}),
  };
  const signatureLayoutJson = JSON.stringify(signatureLayout).replaceAll("<", "\\u003c");
  const letterIdJson = JSON.stringify(String(data.id || "")).replaceAll("<", "\\u003c");
  const signatureEditorScript = `(()=>{
    const page=document.querySelector('.page');
    if(!page)return;
    const letterId=${letterIdJson};
    const storedLayout=${signatureLayoutJson};
    const overlay=document.createElement('div');
    overlay.className='signature-editor-overlay';
    page.append(overlay);
    const overlayRect=overlay.getBoundingClientRect();
    const hint=document.createElement('div');
    hint.className='signature-editor-global-hint';
    hint.innerHTML='<span class="signature-editor-help">Geser atau ubah ukuran, lalu simpan tata letaknya.</span><div class="signature-layer-controls"><button type="button" data-layer-front="stamp">Cap di depan</button><button type="button" data-layer-front="signature">TTD di depan</button></div>';
    overlay.append(hint);
    const resizeHandle=label=>{const button=document.createElement('button');button.className='signature-resize-handle';button.type='button';button.setAttribute('aria-label','Ubah ukuran '+label);button.title='Tarik untuk ubah ukuran';return button};
    const makeItem=(key,image,name,rect,isStamp=false)=>{
      if(!image&&!name)return null;
      const item=document.createElement('div');
      item.className='signature-editor-item';
      item.dataset.signatureItem=key;
      const defaultWidth=Math.max(150,Math.round(rect.width||165));
      const defaultHeight=isStamp?Math.max(48,Math.round(rect.height||76)):Math.max(38,Math.round(rect.height||54));
      const saved=storedLayout.version>=4?storedLayout[key]||{}:{};
      const width=Math.max(48,Number(saved.width)||(key==='stamp'?132:defaultWidth));
      const height=Math.max(38,Number(saved.height)||(key==='stamp'?132:defaultHeight));
      const layer=Number(saved.zIndex)|| (key==='stamp'?1000:key==='signature'?100:2);
      const left=Number.isFinite(Number(saved.x))&&storedLayout.version>=4?Number(saved.x):rect.left-overlayRect.left-(defaultWidth-(rect.width||defaultWidth))/2;
      const top=Number.isFinite(Number(saved.y))&&storedLayout.version>=4?Number(saved.y):rect.top-overlayRect.top;
      item.style.cssText='left:'+Math.max(0,left)+'px;top:'+Math.max(0,top)+'px;width:'+width+'px;height:'+height+'px;z-index:'+layer;
      if(image){image.className='signature-editor-image';item.append(image)}
      item.append(resizeHandle(isStamp?'cap':(name?.textContent||'tanda tangan').trim()));
      overlay.append(item);
      return item;
    };
    const wrapExisting=(key,block,isStamp=false)=>{
      if(!block)return;
      const image=block.matches('img')?block:block.querySelector('img.signature-image, img');
      const name=null;
      const rect=(image||name||block).getBoundingClientRect();
      const bounds={left:rect.left,top:rect.top,width:rect.width||165,height:rect.height||76};
      makeItem(key,image,null,bounds,isStamp);
    };
    document.querySelectorAll('.signature-grid .signature').forEach((block,index)=>{
      const image=block.querySelector('img.signature-image');
      if(!image)return;
      const imageRect=image.getBoundingClientRect();
      const bounds={left:imageRect.left,top:imageRect.top,width:imageRect.width||165,height:imageRect.height||44};
      const placeholder=document.createElement('div');
      placeholder.className='signature-flow-placeholder';
      placeholder.style.height=Math.max(40,imageRect.height+4)+'px';
      image.replaceWith(placeholder);
      makeItem(index===0?'pic':'accountant',image,null,bounds,false);
    });
    const head=document.querySelector('.head-sign');
    const headStage=head?.querySelector('.signature-editor-stage');
    const headSignature=headStage?.querySelector('[data-signature-item="signature"]');
    const headStamp=headStage?.querySelector('[data-signature-item="stamp"]');
    if(headSignature){
      const image=headSignature.querySelector('img');
      const rect=headSignature.getBoundingClientRect();
      const bounds={left:rect.left,top:rect.top,width:rect.width,height:rect.height};
      makeItem('signature',image,null,bounds,false);
    }
    if(headStamp)wrapExisting('stamp',headStamp,true);
    if(headStage)headStage.style.visibility='hidden';
    const readLayout=()=>{const result={version:4};overlay.querySelectorAll('[data-signature-item]').forEach(item=>{result[item.dataset.signatureItem]={x:Math.round(parseFloat(item.style.left)||0),y:Math.round(parseFloat(item.style.top)||0),width:Math.round(item.offsetWidth),height:Math.round(item.offsetHeight),zIndex:Number(item.style.zIndex)||1}});return result};
    const markLayoutDirty=()=>{
      hint.querySelector('.signature-editor-help').textContent=letterId?'Perubahan belum disimpan. Tekan Simpan tata letak.':'Perubahan hanya untuk pratinjau ini.';
      if(letterId)parent.setSppSignatureLayoutDirty?.(true);
    };
    window.getSppSignatureLayout=readLayout;
    window.sppPreviewLetterId=letterId;
    const layerControls=hint.querySelector('.signature-layer-controls');
    if(!overlay.querySelector('[data-signature-item="stamp"]')||!overlay.querySelector('[data-signature-item="signature"]'))layerControls.remove();
    else {
      const stamp=overlay.querySelector('[data-signature-item="stamp"]');
      const signature=overlay.querySelector('[data-signature-item="signature"]');
      const updateLayerButtons=front=>layerControls.querySelectorAll('[data-layer-front]').forEach(button=>{
        const active=button.dataset.layerFront===front;
        button.classList.toggle('is-active',active);
        button.setAttribute('aria-pressed',String(active));
      });
      const initialFront=(Number(signature.style.zIndex)||100)>(Number(stamp.style.zIndex)||1000)?'signature':'stamp';
      if(initialFront==='stamp'){
        stamp.style.setProperty('z-index','1000','important');signature.style.setProperty('z-index','100','important');
        stamp.classList.add('layer-front');signature.classList.remove('layer-front');
      }else{
        signature.style.setProperty('z-index','1000','important');stamp.style.setProperty('z-index','100','important');
        signature.classList.add('layer-front');stamp.classList.remove('layer-front');
      }
      updateLayerButtons(initialFront);
      layerControls.onclick=event=>{
        const button=event.target.closest('[data-layer-front]');if(!button)return;
        event.preventDefault();event.stopPropagation();
        const front=button.dataset.layerFront;
        if(front==='stamp'){
          stamp.style.setProperty('z-index','1000','important');signature.style.setProperty('z-index','100','important');
          stamp.classList.add('layer-front');signature.classList.remove('layer-front');overlay.append(stamp);
        }else{
          signature.style.setProperty('z-index','1000','important');stamp.style.setProperty('z-index','100','important');
          signature.classList.add('layer-front');stamp.classList.remove('layer-front');overlay.append(signature);
        }
        overlay.querySelectorAll('.is-selected').forEach(node=>node.classList.remove('is-selected'));
        (front==='stamp'?stamp:signature).classList.add('is-selected');
        updateLayerButtons(front);
        markLayoutDirty();
      };
    }
    overlay.addEventListener('pointerdown',event=>{
      const item=event.target.closest('[data-signature-item]');
      if(!item)return;
      event.preventDefault();
      overlay.querySelectorAll('.is-selected').forEach(node=>node.classList.remove('is-selected'));
      item.classList.add('is-selected');
      const resizing=Boolean(event.target.closest('.signature-resize-handle'));
      const start={x:event.clientX,y:event.clientY,left:parseFloat(item.style.left)||0,top:parseFloat(item.style.top)||0,width:item.offsetWidth,height:item.offsetHeight,aspect:item.offsetWidth/Math.max(1,item.offsetHeight)};
      item.setPointerCapture(event.pointerId);
      const move=moveEvent=>{
        const dx=moveEvent.clientX-start.x,dy=moveEvent.clientY-start.y;
        if(resizing){
          const width=Math.max(48,Math.min(overlay.clientWidth,start.width+Math.max(dx,dy)*.7));
          const height=Math.max(38,Math.min(160,width/Math.max(.2,start.aspect)));
          item.style.width=width+'px';item.style.height=height+'px';
          item.style.left=Math.max(0,Math.min(overlay.clientWidth-width,start.left))+'px';
          item.style.top=Math.max(0,Math.min(overlay.clientHeight-height,start.top))+'px';
        }else{
          item.style.left=Math.max(0,Math.min(overlay.clientWidth-start.width,start.left+dx))+'px';
          item.style.top=Math.max(0,Math.min(overlay.clientHeight-start.height,start.top+dy))+'px';
        }
      };
      const finish=()=>{
        item.removeEventListener('pointermove',move);item.removeEventListener('pointerup',finish);item.removeEventListener('pointercancel',finish);
        markLayoutDirty();
      };
      item.addEventListener('pointermove',move);item.addEventListener('pointerup',finish,{once:true});item.addEventListener('pointercancel',finish,{once:true});
    });
  })();`;
  const signatureSource = settings.sppHeadSignatureDataUrl;
  const stampSource = data.useHeadStamp ? settings.sppHeadStampDataUrl : "";
  const editorItem = (type, source, alt, defaults) => {
    if (typeof source !== "string" || !source.startsWith("data:image/")) return "";
    const x = defaults.x;
    const y = defaults.y;
    const width = defaults.width;
    const height = defaults.height;
    return `<div class="signature-editor-item" data-signature-item="${type}" style="left:${x}px;top:${y}px;width:${width}px;height:${height}px"><img src="${safe(source)}" alt="${safe(alt)}"><button class="signature-resize-handle" type="button" aria-label="Ubah ukuran ${safe(alt)}" title="Tarik untuk ubah ukuran"></button></div>`;
  };
  const signatureEditorItems = `${editorItem("signature", signatureSource, "Tanda tangan Kepala SPPG", { x: 55, y: 28, width: 165, height: 54 })}${editorItem("stamp", stampSource, "Cap Kepala SPPG", { x: 170, y: 18, width: 76, height: 76 })}`;
  const foundation = safe(settings.foundationName || "Nama Yayasan");
  const kitchen = safe(settings.kitchenName || "Nama SPPG / Dapur");
  const kitchenDisplayName = kitchen.replace(/^SPPG\s+/i, "");
  const itemCategoryLabel =
    data.itemCategory === "operasional" ? "Operasional" : "Bahan Baku";
  const address = safe(settings.kitchenAddress || "Alamat SPPG");
  const phone = safe(settings.kitchenPhone || "");
  const leftLogoUrl =
    typeof (settings.leftLogoDataUrl || settings.foundationLogoDataUrl) ===
      "string" &&
    (settings.leftLogoDataUrl || settings.foundationLogoDataUrl).startsWith(
      "data:image/",
    )
      ? settings.leftLogoDataUrl || settings.foundationLogoDataUrl
      : "";
  const rightLogoUrl =
    typeof settings.rightLogoDataUrl === "string" &&
    settings.rightLogoDataUrl.startsWith("data:image/")
      ? settings.rightLogoDataUrl
      : "";
  const logoUrl = leftLogoUrl;
  const total = data.suppliers.reduce(
    (sum, supplier) => sum + Number(supplier.amount || 0),
    0,
  );
  const supplierGroups = new Map();
  data.suppliers.forEach((supplier, index) => {
    const groupKey = [
      supplier.supplierName,
      supplier.bankName,
      supplier.accountNumber,
    ]
      .map((value) => String(value || "").trim().toLocaleLowerCase("id-ID"))
      .join("|");
    if (!supplierGroups.has(groupKey)) supplierGroups.set(groupKey, []);
    supplierGroups.get(groupKey).push({ supplier, index });
  });
  const supplierRows = [...supplierGroups.values()]
    .map((group) =>
      group
        .map(({ supplier, index }, rowIndex) => {
          const supplierCells = rowIndex === 0
            ? `<td rowspan="${group.length}" style="vertical-align:middle">${safe(supplier.supplierName || "-")}</td><td rowspan="${group.length}" style="vertical-align:middle">${safe(supplier.bankName || "-")}</td><td rowspan="${group.length}" style="vertical-align:middle">${safe(supplier.accountNumber || "-")}</td>`
            : "";
          return `<tr><td class="center">${index + 1}</td><td>${safe(supplier.itemName)}</td><td class="number">${Number(supplier.quantity || 0).toLocaleString("id-ID")}</td><td class="center">${safe(supplier.unit)}</td><td class="number">Rp ${Number(supplier.unitPrice || 0).toLocaleString("id-ID")}</td><td class="number">Rp ${Number(supplier.amount || 0).toLocaleString("id-ID")}</td>${supplierCells}</tr>`;
        })
        .join(""),
    )
    .join("");
  const totalRow = `<tr class="sumrow"><td colspan="5" class="center"><b>JUMLAH</b></td><td class="number"><b>Rp ${total.toLocaleString("id-ID")}</b></td><td colspan="3"></td></tr>`;
  const attachments = normalizeSppAttachments(data.attachments);
  const productCollages = attachments.productLayouts.map(
    (group, index) =>
      `<article class="product-collage"><h3>FOTO BARANG - LAYOUT ${index + 1} (${group.layout} FOTO)</h3><div class="product-photo-grid layout-${group.layout}">${group.photos.map((photo) => `<figure><img src="${safe(photo.dataUrl)}" alt="${safe(photo.name)}"><figcaption>${safe(photo.name)}</figcaption></figure>`).join("")}</div></article>`,
  );
  const productPhotoSheets = [];
  for (let start = 0; start < productCollages.length; start += 2) {
    productPhotoSheets.push(
      `<section class="attachment-sheet product-sheet"><div class="product-collage-stack">${productCollages.slice(start, start + 2).join("")}</div></section>`,
    );
  }
  const invoicePhotoSheets = attachments.invoicePhotos.map(
    (photo, index) =>
      `<section class="attachment-sheet invoice-sheet"><h3>FOTO NOTA - LEMBAR ${index + 1}/${attachments.invoicePhotos.length}</h3><figure><img src="${safe(photo.dataUrl)}" alt="${safe(photo.name)}"><figcaption>${safe(photo.name)}</figcaption></figure></section>`,
  );
  const hasAttachments =
    productPhotoSheets.length + invoicePhotoSheets.length > 0;
  const attachmentsHtml = hasAttachments
    ? [...productPhotoSheets, ...invoicePhotoSheets].join("")
    : `<p class="empty-attachments">${isSample ? "Contoh lampiran foto barang dan foto nota akan ditampilkan di halaman ini." : "Tidak ada foto barang atau foto nota yang dilampirkan."}</p>`;
  const purpose = "";
  const recipientAddress = "";
  const addressForPlace = String(settings.kitchenAddress || "");
  const countyMatch = addressForPlace.match(
    /\b(kabupaten|kab\.?|kota)\s+([^,]+)/i,
  );
  const place = safe(
    countyMatch
      ? `${countyMatch[1].toLocaleLowerCase("id-ID").startsWith("kota") ? "Kota" : "Kabupaten"} ${countyMatch[2]
          .trim()
          .toLocaleLowerCase("id-ID")
          .replace(/(^|[\s-])\p{L}/gu, (letter) => letter.toLocaleUpperCase("id-ID"))}`
      : "Kabupaten Ogan Ilir",
  );
  const kecamatanMatch = String(settings.kitchenAddress || "").match(
    /\bkecamatan\s+([^,]+)/i,
  );
  const kecamatan = safe(
    kecamatanMatch
      ? `Kecamatan ${kecamatanMatch[1]
          .trim()
          .toLocaleLowerCase("id-ID")
          .replace(/(^|[\s-])\p{L}/gu, (letter) => letter.toLocaleUpperCase("id-ID"))}`
      : "Kecamatan Indralaya Utara",
  );
  const html = `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;background:#e8edf2;color:#111;font:10px/1.45 Arial,sans-serif}.page{position:relative;width:210mm;min-height:297mm;margin:16px auto;padding:18mm 19mm;background:#fff;box-shadow:0 4px 20px #0002}.page-two{page-break-before:always}.kop{display:flex;align-items:center;justify-content:center;gap:12px;text-align:center;border-bottom:3px double #111;padding:0 0 9px}.logo{width:62px;height:62px;object-fit:contain;flex:none}.koptext{flex:1}.foundation{font-size:12px;font-weight:bold;text-transform:uppercase}.kitchen{font-size:12px;font-weight:bold;text-transform:uppercase;margin-top:2px}.address,.contact{font-size:9px}.doc-title{text-align:center;font-weight:bold;margin:10px 0 14px;font-size:11px}.letter-number{margin:-8px 0 9px;text-align:center;font-size:9px}.properties{margin:0 0 2px}.recipient{margin:0 0 12px}.intro{margin:0 0 8px;text-align:justify}.summary-title{margin:10px auto 0;width:68%;border:1px solid #111;background:#dbe7f8;text-align:center;font-weight:bold;padding:3px}.summary-subtitle{margin:0 auto;width:68%;border:1px solid #111;border-top:0;background:#dbe7f8;text-align:center;font-weight:bold;padding:3px}.summary-date{margin:0 auto 8px;width:68%;border:1px solid #111;border-top:0;background:#dbe7f8;text-align:center;padding:3px}table{width:100%;border-collapse:collapse;font-size:8px;table-layout:fixed}th,td{border:1px solid #111;padding:5px 4px;overflow-wrap:anywhere;vertical-align:middle}th{background:#c9ddf2;text-align:center;font-weight:bold}.number{text-align:right;white-space:nowrap}.center{text-align:center}.sumrow td{background:#dbe7f8}.closing{margin:12px 0 0;text-align:justify}.date{text-align:right;margin:8px 0}.signature-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;text-align:center;margin-top:12px;font-size:9px}.signature{min-height:86px}.signature .gap{height:42px}.signature-image{display:block;max-width:120px;width:auto;height:40px;object-fit:contain;margin:2px auto}.sign-name{font-weight:bold;text-decoration:underline}.head-sign{text-align:center;margin:4px auto 0;width:50%;font-size:9px}.head-sign .gap{height:44px}.page-heading{text-align:center;font-weight:bold;font-size:11px;margin:0 0 14px}.attachments{display:block}.attachment-sheet{break-inside:avoid;page-break-inside:avoid;min-height:238mm;padding:3mm 0}.attachment-sheet+.attachment-sheet{break-before:page;page-break-before:always}.attachment-sheet h3{text-align:center;font-size:11px;margin:0 0 8mm}.product-photo-grid{display:grid;gap:6mm;align-content:start}.product-photo-grid.layout-1,.product-photo-grid.layout-2{grid-template-columns:1fr}.product-photo-grid.layout-3,.product-photo-grid.layout-4{grid-template-columns:repeat(2,minmax(0,1fr))}.product-photo-grid.layout-5,.product-photo-grid.layout-6{grid-template-columns:repeat(3,minmax(0,1fr))}.product-photo-grid figure,.invoice-sheet figure{min-width:0;margin:0;border:1px solid #cbd5e1;padding:3mm;break-inside:avoid}.product-photo-grid img{display:block;width:100%;object-fit:contain}.product-photo-grid.layout-1 img{height:215mm}.product-photo-grid.layout-2 img{height:103mm}.product-photo-grid.layout-3 img,.product-photo-grid.layout-4 img{height:96mm}.product-photo-grid.layout-5 img,.product-photo-grid.layout-6 img{height:74mm}.invoice-sheet figure{height:232mm;display:flex;flex-direction:column;align-items:center;justify-content:center}.invoice-sheet img{display:block;width:100%;height:218mm;object-fit:contain}.attachment-sheet figcaption{margin-top:2mm;text-align:center;font-size:9px;overflow-wrap:anywhere}.empty-attachments{text-align:center;margin-top:30px;color:#666}.sample{position:absolute;right:19mm;top:6mm;font-size:8px;color:#94a3b8}@page{size:A4;margin:0}@media print{body{background:#fff}.page{width:210mm;min-height:297mm;margin:0;padding:18mm 19mm;box-shadow:none;page-break-after:always}.page:last-child{page-break-after:auto}.page-two.empty{display:none}.sample{display:none}}</style></head><body><main class="page">${isSample ? '<span class="sample">CONTOH TEMPLATE</span>' : ""}<header class="kop">${logoUrl ? `<img class="logo" src="${safe(logoUrl)}" alt="Logo">` : ""}<div class="koptext"><div class="foundation">${foundation}</div><div class="kitchen">${kitchen}</div><div class="address">${address}</div>${phone ? `<div class="contact">Telp. ${phone}</div>` : ""}</div></header><div class="doc-title">SURAT PERMINTAAN PEMBAYARAN</div><div class="letter-number">Nomor: ${safe(data.number)}</div><div class="properties">Sifat : ${safe(data.urgency)}<br>Perihal : ${safe(data.category)}</div><div class="recipient">Kepada Yth.<br><b>${safe(data.recipient)}</b>${recipientAddress ? `<br>${recipientAddress}` : ""}<br>Di Tempat</div><p class="intro">Sehubungan dengan pelaksanaan kegiatan Makan Bergizi Gratis tanggal ${safe(formatLetterDate(data.date))} di ${kitchen}, ${address}, maka kami mengajukan permintaan pembayaran dana belanja (kategori: ${safe(data.category)}). Biaya kepada pihak supplier sebagaimana rincian berikut:</p><div class="summary-title">REKAP BIAYA ${itemCategoryLabel.toLocaleUpperCase("id-ID")} - ${safe(data.category).toLocaleUpperCase("id-ID")}</div><div class="summary-subtitle">${kitchen.toLocaleUpperCase("id-ID")}</div><div class="summary-date">TANGGAL (${safe(formatLetterDate(data.date))})</div><table><thead><tr><th style="width:5%">NO</th><th style="width:18%">NAMA BARANG</th><th style="width:8%">QTY</th><th style="width:8%">SATUAN</th><th style="width:12%">HARGA SATUAN</th><th style="width:14%">TOTAL</th><th style="width:14%">NOMOR REKENING</th><th style="width:8%">NAMA BANK</th><th style="width:13%">NAMA SUPPLIER</th></tr></thead><tbody>${supplierRows}${totalRow}</tbody></table><p class="intro">Total pembayaran sebesar <b>Rp ${total.toLocaleString("id-ID")}</b> (<i>${safe(terbilangRupiah(total))}</i>). ${purpose}</p><p class="closing">Demikian surat permintaan pembayaran ini kami buat dan ajukan untuk digunakan sebagaimana mestinya. Atas perhatiannya kami ucapkan terima kasih.</p><p class="date">${place}, ${safe(formatLetterDate(data.date))}</p><div class="signature-grid"><div class="signature">Mengetahui,<br>PIC SPPG ${kitchenDisplayName}${signatureImage("sppPicSignatureDataUrl", "PIC SPPG")}<div class="sign-name">${safe(picSignerName)}</div></div><div class="signature">Akuntan SPPG ${kitchenDisplayName}${signatureImage("sppAccountantSignatureDataUrl", "Akuntan")}<div class="sign-name">${safe(accountantSignerName)}</div></div></div><div class="head-sign">Kepala SPPG ${kitchenDisplayName}${signatureImage("sppHeadSignatureDataUrl", "Kepala SPPG")}<div class="sign-name">${safe(headSignerName)}</div></div></main><section class="page page-two${hasAttachments ? "" : " empty"}"><div class="attachments">${attachmentsHtml}</div></section></body></html>`;
  previewFrame.srcdoc = html
    .replace(
      `<div class="properties">Sifat : ${safe(data.urgency)}<br>Perihal : ${safe(data.category)}</div>`,
      `<div class="properties">Sifat : ${safe(data.urgency)}</div>`,
    )
    .replace(` (kategori: ${safe(data.category)})`, "")
    .replace(
      `di ${kitchen}, ${address}, maka kami mengajukan`,
      `di ${kecamatan}, maka kami mengajukan`,
    )
    .replace(/(<div class="summary-title">REKAP BIAYA [^<]*?)(?:-| - )[^<]*(<\/div>)/, "$1$2")
    .replace(`Akuntan SPPG ${kitchenDisplayName}`, `AKUNTAN SPPG ${kitchenDisplayName}`)
    .replace(`Kepala SPPG ${kitchenDisplayName}`, `KEPALA SPPG ${kitchenDisplayName}`)
    .replace(
      `<div class="head-sign">KEPALA SPPG ${kitchenDisplayName}${signatureImage("sppHeadSignatureDataUrl", "Kepala SPPG")}<div class="sign-name">`,
      `<div class="head-sign">KEPALA SPPG ${kitchenDisplayName}<div class="signature-editor-hint">Geser tanda tangan atau cap; tarik sudut untuk ubah ukuran</div><div class="signature-editor-stage">${signatureEditorItems}</div><div class="sign-name">`,
    )
    .replace("). </p>", ").</p>")
    .replace(
      '<th style="width:14%">NOMOR REKENING</th><th style="width:8%">NAMA BANK</th><th style="width:13%">NAMA SUPPLIER</th>',
      '<th style="width:15%">NAMA SUPPLIER</th><th style="width:10%">NAMA BANK</th><th style="width:20%">NOMOR REKENING</th>',
    )
    .replace(
      '<th style="width:14%">NOMOR REKENING</th><th style="width:8%">NAMA BANK</th><th style="width:13%">NAMA SUPPLIER</th>',
      '<th style="width:35%">SUPPLIER / BANK / REKENING</th>',
    )
    .replace(
      '<div class="koptext">',
      `${rightLogoUrl ? `<img class="logo logo-right" src="${safe(rightLogoUrl)}" alt="Logo kanan">` : ""}<div class="koptext">`,
    )
    .replace('alt="Logo"', 'alt="Logo kiri"')
    .replace(
      "</head>",
      `<style>
    .logo-right{order:3}
    .summary-title,.summary-subtitle,.summary-date{width:100%;margin-left:0;margin-right:0}
    .signature{min-height:102px}
    .signature-image{max-width:165px;height:54px}
    .signature .gap,.head-sign .gap{height:52px}
    .head-sign{width:68%;min-width:325px}
    .signature-editor-hint{visibility:hidden}
    .signature-editor-overlay{position:absolute;inset:0;z-index:20;pointer-events:none}
    .signature-editor-stage{position:relative;width:100%;height:54px;margin:0 auto;touch-action:none;overflow:visible}
    .signature-editor-global-hint{position:absolute;z-index:10001;right:8mm;bottom:8mm;display:flex;flex-direction:column;align-items:center;gap:5px;max-width:82mm;padding:6px 8px;border:1px solid #bae6fd;border-radius:8px;background:#f0f9ff;color:#0369a1;font:8px/1.35 Arial,sans-serif;text-align:center;pointer-events:auto}
    .signature-layer-controls{display:flex;gap:5px}
    .signature-layer-controls button{border:1px solid #bae6fd;border-radius:6px;background:white;padding:4px 7px;color:#075985;font:700 8px Arial,sans-serif;cursor:pointer}
    .signature-layer-controls button.is-active{border-color:#0369a1;background:#0369a1;color:white;box-shadow:0 1px 4px #0369a155}
    .signature-editor-item{position:absolute;z-index:2;display:flex;flex-direction:column;align-items:center;justify-content:center;cursor:move;user-select:none;touch-action:none;pointer-events:auto}
    .signature-editor-image{display:block;flex:1;width:100%;min-height:0;max-width:none;margin:0;object-fit:contain;pointer-events:none;mix-blend-mode:multiply}
    .signature-flow-placeholder{display:block;width:100%;pointer-events:none}
    .signature-editor-item[data-signature-item="stamp"] .signature-editor-image{height:100%;flex:none}
    .signature-editor-name{display:flex;flex:none;min-height:16px;align-items:center;justify-content:center;width:100%;margin:0;font-size:9px;line-height:1.15;text-align:center;white-space:nowrap}
    .signature-editor-item.is-selected{outline:1px dashed #0284c7;outline-offset:2px}
    .signature-editor-item[data-signature-item="stamp"].layer-front .signature-editor-image{position:relative;z-index:1;opacity:1;filter:contrast(1.7) saturate(1.2)}
    .signature-resize-handle{position:absolute;z-index:2;right:-5px;bottom:-5px;width:13px;height:13px;border:2px solid #fff;border-radius:50%;background:#0284c7;box-shadow:0 0 0 1px #0284c7;cursor:nwse-resize}
    .attachment-sheet{height:auto;min-height:0;padding:0;overflow:visible;display:block;break-inside:avoid;page-break-inside:avoid}
    .attachment-sheet h3{margin:0 0 2mm;font-size:8px;line-height:1}
    .product-sheet{height:250mm;display:flex;align-items:center;justify-content:center;overflow:hidden}
    .product-collage-stack{width:100%;height:216mm;display:grid;grid-template-rows:repeat(2,108mm);align-content:center;justify-items:center;gap:0}
    .product-collage{width:100%;height:108mm;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;overflow:hidden}
    .product-collage h3{height:5mm;margin:0;font-size:8px;line-height:1}
    .product-photo-grid{width:120mm;height:auto;max-width:100%;gap:0;grid-auto-flow:row;align-content:start;margin:0 auto}
    .product-photo-grid.layout-1{width:70mm;grid-template-columns:1fr;grid-template-rows:1fr}
    .product-photo-grid.layout-2{width:120mm;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:1fr}
    .product-photo-grid.layout-3,.product-photo-grid.layout-4{width:120mm;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:repeat(2,minmax(0,1fr))}
    .product-photo-grid.layout-5,.product-photo-grid.layout-6{width:120mm;grid-template-columns:repeat(3,minmax(0,1fr));grid-template-rows:repeat(2,minmax(0,1fr))}
    .product-photo-grid figure{width:100%;height:55mm;min-height:0;padding:0;border:0;border-radius:0;margin:0;overflow:hidden;line-height:0}
    .product-photo-grid.layout-1 figure{height:70mm}
    .product-photo-grid.layout-2 figure{height:55mm}
    .product-photo-grid.layout-3 figure,.product-photo-grid.layout-4 figure{height:48mm}
    .product-photo-grid.layout-5 figure,.product-photo-grid.layout-6 figure{height:42mm}
    .product-photo-grid img{display:block;width:100%;height:100%;object-fit:cover}
    .product-photo-grid.layout-1 img,.product-photo-grid.layout-2 img,.product-photo-grid.layout-3 img,.product-photo-grid.layout-4 img,.product-photo-grid.layout-5 img,.product-photo-grid.layout-6 img{height:100%}
    .product-photo-grid figcaption{display:none}
    .invoice-sheet{height:250mm;display:flex;flex-direction:column;align-items:center;justify-content:center}
    .invoice-sheet h3{margin:0 0 3mm;font-size:8px}
    .invoice-sheet figure{width:85mm;height:75mm;margin:0;border:0;padding:0;display:flex;flex-direction:column;align-items:center;justify-content:center;overflow:hidden}
    .invoice-sheet img{width:100%;height:68mm;max-width:85mm;object-fit:contain}
    .invoice-sheet figcaption{margin-top:1mm;font-size:7px;line-height:1.1;max-width:100%;overflow-wrap:anywhere}
    @media print{.signature-editor-global-hint,.signature-resize-handle{display:none!important}.signature-editor-item.is-selected{outline:0!important}.attachment-sheet+.attachment-sheet{break-before:page;page-break-before:always}}
  </style></head>`,
    )
    .replace("</body>", `<script>${signatureEditorScript}</script></body>`);
  document.getElementById("sppPreviewTitle").textContent = isSample
    ? "Contoh Template Surat Permintaan Pembayaran"
    : "Pratinjau Surat Permintaan Pembayaran";
  window.setSppSignatureLayoutDirty(false);
  document.getElementById("sppPreviewModal").classList.remove("hidden");
  document.getElementById("sppPreviewModal").classList.add("flex");
}

window.updateSppLetterNumberPreview = function () {
  if (sppEditingLetterId || sppNewLetterNumber) return;
  const dateInput = document.getElementById("sppLetterDate");
  const numberInput = document.getElementById("sppLetterNumber");
  if (!numberInput) return;
  numberInput.value = getNextSppLetterNumberPreview(
    dateInput?.value || getLocalDateString(),
  );
};

window.openSppForm = function () {
  const form = document.querySelector("#sppFormModal form");
  form?.reset();
  sppEditingLetterId = "";
  sppNewLetterNumber = "";
  sppNewLetterNumberDate = "";
  document.getElementById("sppLetterId").value = "";
  document.getElementById("sppFormTitle").textContent =
    "Buat Surat Permintaan Pembayaran";
  const submitButton = form?.querySelector("button[type='submit']");
  if (submitButton)
    submitButton.innerHTML =
      '<i class="fa-solid fa-eye mr-1"></i>Simpan &amp; Pratinjau';
  const today = getLocalDateString();
  sppNewLetterRef = createPaymentLetterDraft("surat_permintaan_pembayaran").ref;
  document.getElementById("sppLetterNumber").value =
    getPaymentLetterNumber("surat_permintaan_pembayaran", sppNewLetterRef);
  sppProductPhotoLayouts = [];
  sppInvoicePhotos = [];
  sppProductPhotoLayout = 1;
  sppDatabaseProductPhotos = [];
  document.getElementById("sppProductPhotoLayout").value = "1";
  document.getElementById("sppProductPhotoDate").value = today;
  document.getElementById("sppProductPhotoFiles").value = "";
  document.getElementById("sppInvoicePhotoFiles").value = "";
  renderSppAttachmentPreviews();
  document.getElementById("sppSupplierRows").innerHTML = "";
  window.setSppItemCategory("bahan_baku");
  document.getElementById("sppLetterDate").value = today;
  window.updateSppLetterNumberPreview();
  document.getElementById("sppBulkItemDate").value = today;
  window.addSppSupplierRow();
  document
    .querySelectorAll("#sppSupplierRows .spp-item-date")
    .forEach((input) => {
      if (!input.value) input.value = today;
    });
  const settings = getSppHeaderSettings();
  document.getElementById("sppRecipient").value = settings.foundationName
    ? `PIC ${settings.foundationName}`
    : "";
  window.refreshSppDatabaseOptions();
  const modal = document.getElementById("sppFormModal");
  modal.classList.remove("hidden");
  modal.classList.add("flex");
  window.loadSppDatabaseProductPhotos();
};

window.editSavedSppLetter = async function (letterId) {
  const letter = (window.appState.sppLetters || []).find(
    (entry) => String(entry.id) === String(letterId),
  );
  if (!letter) return showToast("Surat tidak ditemukan", "error");

  let savedAttachments;
  try {
    savedAttachments = await loadSppAttachmentsFromDrive(letter.attachments);
  } catch (error) {
    showToast(error.message || "Lampiran Google Drive gagal dimuat", "error");
    return;
  }
  window.openSppForm();
  window.setSppItemCategory(
    letter.itemCategory === "operasional" ? "operasional" : "bahan_baku",
  );
  sppEditingLetterId = String(letter.id);
  sppNewLetterRef = null;
  sppNewLetterNumber = "";
  sppNewLetterNumberDate = "";
  document.getElementById("sppLetterId").value = sppEditingLetterId;
  document.getElementById("sppFormTitle").textContent =
    "Edit Surat Permintaan Pembayaran";
  const submitButton = document.querySelector(
    "#sppFormModal form button[type='submit']",
  );
  if (submitButton)
    submitButton.innerHTML =
      '<i class="fa-solid fa-floppy-disk mr-1"></i>Simpan Perubahan &amp; Pratinjau';

  document.getElementById("sppLetterNumber").value =
    letter.number ||
    getNextSppLetterNumberPreview(letter.date || getLocalDateString());
  document.getElementById("sppLetterDate").value = letter.date || "";
  document.getElementById("sppUrgency").value = letter.urgency || "Segera";
  document.getElementById("sppRecipient").value = String(
    letter.recipient || "",
  ).replace(/^Ketua\b/i, "PIC");
  document.getElementById("sppUseHeadStamp").checked =
    letter.useHeadStamp === true;
  document.getElementById("sppBulkItemDate").value =
    letter.suppliers?.[0]?.itemDate || letter.date || getLocalDateString();

  document.getElementById("sppSupplierRows").innerHTML = "";
  const suppliers = Array.isArray(letter.suppliers) ? letter.suppliers : [];
  (suppliers.length ? suppliers : [{}]).forEach((supplier) => {
    window.addSppSupplierRow({
      ...supplier,
      itemDate: supplier.itemDate || letter.date || "",
    });
  });

  sppProductPhotoLayouts = savedAttachments.productLayouts.map((group) => ({
    layout: group.layout,
    photos: [...group.photos],
  }));
  sppInvoicePhotos = [...savedAttachments.invoicePhotos];
  sppProductPhotoLayout = sppProductPhotoLayouts.at(-1)?.layout || 1;
  document.getElementById("sppProductPhotoLayout").value = String(
    sppProductPhotoLayout,
  );
  renderSppAttachmentPreviews();
  window.updateSppPaymentTotal();
};

window.closeSppForm = function () {
  const modal = document.getElementById("sppFormModal");
  modal?.classList.add("hidden");
  modal?.classList.remove("flex");
  sppNewLetterNumber = "";
  sppNewLetterNumberDate = "";
  sppNewLetterRef = null;
};

window.closeSppPreview = function () {
  const modal = document.getElementById("sppPreviewModal");
  modal?.classList.add("hidden");
  modal?.classList.remove("flex");
};

window.adjustSppPreviewZoom = function (change) {
  const next = Math.max(0.5, Math.min(2, Math.round(((window.sppPreviewZoom || 1) + Number(change || 0)) * 10) / 10));
  window.sppPreviewZoom = next;
  const frame = document.getElementById("sppPreviewFrame");
  if (frame) frame.style.zoom = String(next);
  const label = document.getElementById("sppPreviewZoomLabel");
  if (label) label.textContent = `${Math.round(next * 100)}%`;
};

window.resetSppPreviewZoom = function () {
  window.sppPreviewZoom = 1;
  const frame = document.getElementById("sppPreviewFrame");
  if (frame) frame.style.zoom = "1";
  const label = document.getElementById("sppPreviewZoomLabel");
  if (label) label.textContent = "100%";
};

window.printSppPreview = function () {
  const previewFrame = document.getElementById("sppPreviewFrame");
  if (!previewFrame?.contentWindow)
    return showToast("Pratinjau surat belum siap", "error");
  if (previewFrame.dataset.bastReady === "false")
    return showToast("Pratinjau PDF masih diproses, tunggu sebentar", "error");
  previewFrame.contentWindow.focus();
  previewFrame.contentWindow.print();
};

window.setSppSignatureLayoutDirty = function (dirty) {
  const button = document.getElementById("sppSaveSignatureLayoutBtn");
  if (!button) return;
  button.disabled = !dirty;
  button.classList.toggle("opacity-50", !dirty);
  button.classList.toggle("cursor-not-allowed", !dirty);
  button.innerHTML = dirty
    ? '<i class="fa-solid fa-floppy-disk mr-1"></i>Simpan tata letak'
    : '<i class="fa-solid fa-check mr-1"></i>Tata letak tersimpan';
};

window.saveSppPreviewSignatureLayout = async function () {
  const frame = document.getElementById("sppPreviewFrame");
  const target = frame?.contentWindow;
  const letterId = target?.sppPreviewLetterId;
  const layout = target?.getSppSignatureLayout?.();
  if (!letterId || !layout)
    return showToast("Tata letak surat belum siap disimpan", "error");
  const button = document.getElementById("sppSaveSignatureLayoutBtn");
  if (button) {
    button.disabled = true;
    button.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1"></i>Menyimpan...';
  }
  try {
    const saved = await window.saveSppSignatureLayout(letterId, layout);
    if (!saved) throw new Error("Penyimpanan tata letak gagal");
    window.setSppSignatureLayoutDirty(false);
    const help = target.document.querySelector(".signature-editor-help");
    if (help) help.textContent = "Tata letak tersimpan. Geser lagi untuk mengubah.";
  } catch (error) {
    window.setSppSignatureLayoutDirty(true);
    showToast(error.message || "Tata letak tanda tangan/cap gagal disimpan", "error");
  }
};

window.saveSppSignatureLayout = async function (letterId, signatureLayout) {
  if (!letterId) return false;
  const storageKey = `mbgSppSignatureLayouts:${auth.currentUser?.uid || "anonymous"}`;
  let locallySaved = false;
  try {
    const layouts = JSON.parse(localStorage.getItem(storageKey) || "{}");
    layouts[String(letterId)] = signatureLayout;
    localStorage.setItem(storageKey, JSON.stringify(layouts));
    locallySaved = true;
  } catch (error) {
    console.warn("Tata letak tanda tangan/cap gagal disimpan di perangkat:", error);
  }
  if (String(letterId).startsWith("outgoing:")) return locallySaved;
  if (canEditOperationalData()) {
    try {
      const updatedAt = new Date().toISOString();
      await setDoc(
        doc(db, "payment_letters", String(letterId)),
        { signatureLayout, signatureLayoutUpdatedAt: updatedAt },
        { merge: true },
      );
      window.appState.sppLetters = (window.appState.sppLetters || []).map((letter) =>
        String(letter.id) === String(letterId)
          ? { ...letter, signatureLayout, signatureLayoutUpdatedAt: updatedAt }
          : letter,
      );
      return true;
    } catch (error) {
      console.warn("Sinkronisasi tata letak tanda tangan/cap gagal:", error);
    }
  }
  if (locallySaved) {
    showToast("Tata letak tersimpan di perangkat ini; sinkronisasi cloud belum berhasil", "info");
    return true;
  }
  return false;
};

window.previewSppTemplate = function () {
  const signerSettings = getSppHeaderSettings();
  showSppPreview(
    {
      number: "001/SPPG/2026",
      date: getLocalDateString(),
      itemCategory: "bahan_baku",
      urgency: "Segera",
      recipient: "PIC Yayasan Rizqy Aneka Prima",
      category: "Dana Belanja",
      suppliers: [
        {
          itemName: "Beras",
          quantity: 120,
          unit: "Kg",
          unitPrice: 20000,
          amount: 2400000,
          accountNumber: "1234567890",
          bankName: "BRI",
          supplierName: "Toko Pangan Sejahtera",
        },
        {
          itemName: "Telur Ayam",
          quantity: 90,
          unit: "Kg",
          unitPrice: 15000,
          amount: 1350000,
          accountNumber: "0987654321",
          bankName: "BSI",
          supplierName: "UD Sumber Rezeki",
        },
      ],
      attachments: { productLayouts: [], invoicePhotos: [] },
      header: signerSettings,
      picName: signerSettings.sppPicName || "Nama PIC SPPG",
      accountantName: signerSettings.sppAccountantName || "Nama Akuntan",
      headName: signerSettings.sppHeadName || "Nama Kepala SPPG",
    },
    true,
  );
};

window.generateSppLetter = async function (event) {
  event.preventDefault();
  if (!sppEditingLetterId && !window.appState.sppLettersLoaded)
    return showToast(
      "Data nomor surat masih dimuat. Coba simpan kembali sebentar lagi.",
      "error",
    );
  if (!sppEditingLetterId && !sppNewLetterRef)
    sppNewLetterRef = createPaymentLetterDraft("surat_permintaan_pembayaran").ref;
  if (!sppEditingLetterId && !sppNewLetterNumber)
    window.updateSppLetterNumberPreview();
  const savedSettings = getSppHeaderSettings();
  const data = {
    number: document.getElementById("sppLetterNumber").value.trim(),
    date: document.getElementById("sppLetterDate").value,
    itemCategory: getSppItemCategory(),
    useHeadStamp: document.getElementById("sppUseHeadStamp").checked,
    urgency: document.getElementById("sppUrgency").value,
    recipient: document.getElementById("sppRecipient").value.trim(),
    category: "Dana Belanja",
    suppliers: [...document.querySelectorAll("#sppSupplierRows tr")]
      .map((row) => ({
        itemDate: row.querySelector(".spp-item-date").value,
        itemId: row.querySelector(".spp-item-select").value,
        itemName: row.querySelector(".spp-item-name").value.trim(),
        quantity: Number(row.querySelector(".spp-item-quantity").value || 0),
        unit: row.querySelector(".spp-item-unit").value.trim(),
        unitPrice: parseSppMoney(row.querySelector(".spp-item-price").value),
        amount: parseSppMoney(row.querySelector(".spp-item-amount").value),
        accountNumber: row.querySelector(".spp-item-account").value.trim(),
        bankName: row.querySelector(".spp-item-bank").value.trim(),
        supplierId: row.querySelector(".spp-item-supplier-select").value,
        supplierName: row.querySelector(".spp-item-supplier").value.trim(),
      }))
      .filter(
        (row) =>
          row.itemId ||
          row.itemName ||
          row.amount ||
          row.accountNumber ||
          row.bankName ||
          row.supplierId ||
          row.supplierName,
      ),
    attachments: {
      productLayouts: sppProductPhotoLayouts.map((group) => ({
        layout: group.layout,
        photos: [...group.photos],
      })),
      invoicePhotos: [...sppInvoicePhotos],
    },
    picName: String(savedSettings.sppPicName || "").trim(),
    accountantName: String(savedSettings.sppAccountantName || "").trim(),
    headName: String(savedSettings.sppHeadName || "").trim(),
    header: {
      foundationName: savedSettings.foundationName || "",
      foundationLogoDataUrl:
        savedSettings.leftLogoDataUrl ||
        savedSettings.foundationLogoDataUrl ||
        "",
      leftLogoDataUrl:
        savedSettings.leftLogoDataUrl ||
        savedSettings.foundationLogoDataUrl ||
        "",
      rightLogoDataUrl: savedSettings.rightLogoDataUrl || "",
      kitchenName: savedSettings.kitchenName || "",
      kitchenAddress: savedSettings.kitchenAddress || "",
      kitchenPhone: savedSettings.kitchenPhone || "",
      sppPicSignatureDataUrl: savedSettings.sppPicSignatureDataUrl || "",
      sppAccountantSignatureDataUrl:
        savedSettings.sppAccountantSignatureDataUrl || "",
      sppHeadSignatureDataUrl: savedSettings.sppHeadSignatureDataUrl || "",
      sppHeadStampDataUrl: savedSettings.sppHeadStampDataUrl || "",
    },
  };
  if (data.useHeadStamp && !data.header.sppHeadStampDataUrl)
    return showToast(
      "Unggah dan simpan gambar cap Kepala SPPG terlebih dahulu di halaman Setting.",
      "error",
    );
  if (!data.picName || !data.accountantName || !data.headName)
    return showToast(
      "Isi nama PIC, akuntan, dan kepala SPPG terlebih dahulu di halaman Setting",
      "error",
    );
  if (!data.date || !data.suppliers.length)
    return showToast(
      "Tanggal dan minimal satu rincian pembayaran harus diisi",
      "error",
    );
  const invalidRow = data.suppliers.some(
    (row) =>
      !row.itemDate ||
      !row.itemId ||
      !row.itemName ||
      row.quantity <= 0 ||
      row.unitPrice <= 0 ||
      row.amount !== row.quantity * row.unitPrice ||
      !row.supplierId ||
      !row.accountNumber ||
      !row.bankName ||
      !row.supplierName,
  );
  if (invalidRow)
    return showToast(
      "Pilih barang sesuai tanggal, isi jumlah pembayaran, dan pilih supplier pada setiap baris",
      "error",
    );
  if (!data.suppliers.some((row) => row.amount > 0))
    return showToast("Jumlah pembayaran harus lebih dari nol", "error");
  const incompleteLayout = data.attachments.productLayouts.find(
    (group) => group.photos.length !== group.layout,
  );
  if (incompleteLayout)
    return showToast(
      `Layout foto barang ${incompleteLayout.layout} harus berisi tepat ${incompleteLayout.layout} foto sebelum disimpan`,
      "error",
    );
  const submitButton = document.querySelector(
    "#sppFormModal form button[type='submit']",
  );
  const total = data.suppliers.reduce(
    (sum, supplier) => sum + Number(supplier.amount || 0),
    0,
  );
  const now = new Date().toISOString();
  const existingLetter = sppEditingLetterId
    ? (window.appState.sppLetters || []).find(
        (letter) => String(letter.id) === sppEditingLetterId,
      )
    : null;
  const letterRef = sppEditingLetterId
    ? doc(db, "payment_letters", sppEditingLetterId)
    : sppNewLetterRef || createPaymentLetterDraft("surat_permintaan_pembayaran").ref;
  const previewAttachments = data.attachments;
  const uploadedIds = [];
  let uploadAccessToken = "";
  let firestoreSaved = false;
  try {
    const newPhotoCount = getSppAttachmentPhotos(
      normalizeSppAttachments(data.attachments),
    ).filter(
      (photo) =>
        !photo.driveFileId &&
        /^(?:data:image\/|https?:\/\/)/i.test(String(photo.dataUrl || "")),
    ).length;
    setButtonLoading(
      submitButton,
      true,
      newPhotoCount ? "Menyiapkan foto ke Google Drive..." : "Menyimpan surat...",
    );
    const updateLoadingLabel = (label) => {
      if (submitButton)
        submitButton.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i><span>${label}</span>`;
    };
    const savedAttachments = await saveSppAttachmentsToDrive(
      data.attachments,
      (completed, count) => {
        updateLoadingLabel(`Mengunggah foto ke Drive ${completed}/${count}...`);
      },
      uploadedIds,
    );
    uploadAccessToken = window.appState.driveAccessToken || "";
    updateLoadingLabel(
      sppEditingLetterId ? "Menyimpan perubahan..." : "Menyimpan surat...",
    );
    if (!sppEditingLetterId) {
      if (!sppNewLetterNumber || sppNewLetterNumberDate !== data.date) {
        sppNewLetterNumber = await reserveSppLetterNumber(data.date);
        sppNewLetterNumberDate = data.date;
      }
      data.number = sppNewLetterNumber;
      document.getElementById("sppLetterNumber").value = sppNewLetterNumber;
    }
    const savedLetter = {
      ...data,
      attachments: savedAttachments,
      number:
        data.number ||
        getPaymentLetterNumber("surat_permintaan_pembayaran", letterRef),
      type: "surat_permintaan_pembayaran",
      total,
      createdAt: existingLetter?.createdAt || now,
      updatedAt: now,
      createdByEmail:
        existingLetter?.createdByEmail || window.appState.user?.email || "",
      createdByName:
        existingLetter?.createdByName ||
        window.appState.user?.displayName ||
        window.appState.user?.email ||
        "",
    };
    await setDoc(letterRef, savedLetter);
    firestoreSaved = true;
    savedLetter.id = letterRef.id;
    const nextLetters = new Map(
      (window.appState.sppLetters || []).map((letter) => [
        String(letter.id),
        letter,
      ]),
    );
    nextLetters.set(String(letterRef.id), savedLetter);
    window.appState.sppLetters = [...nextLetters.values()];
    window.appState.sppLettersLoaded = true;
    renderSppLetters();
    sppEditingLetterId = "";
    sppNewLetterRef = null;
    sppNewLetterNumber = "";
    sppNewLetterNumberDate = "";
    closeSppForm();
    showSppPreview({ ...savedLetter, attachments: previewAttachments });
    showToast(
      existingLetter
        ? "Perubahan surat berhasil disimpan"
        : "Surat berhasil disimpan dan foto asli tersimpan di Google Drive",
      "success",
    );
  } catch (error) {
    const cleanupToken =
      uploadAccessToken || window.appState.driveAccessToken || "";
    const failedCleanup = !firestoreSaved && uploadedIds.length
      ? cleanupToken
        ? await trashSppDriveFiles(uploadedIds, cleanupToken)
        : uploadedIds
      : [];
    const cleanupMessage = failedCleanup.length
      ? ` ${failedCleanup.length} foto yang gagal disimpan belum dapat dibersihkan dari Drive.`
      : "";
    showToast(
      firestoreSaved
        ? `Surat berhasil disimpan, tetapi tampilan setelah penyimpanan gagal: ${error.message || "terjadi kesalahan"}.`
        : `${error.message || "Surat gagal disimpan"}${cleanupMessage}`,
      "error",
    );
  } finally {
    setButtonLoading(submitButton, false);
  }
};

window.openStockItemModal = function () {
  if (!canEditOperationalData()) return showToast("Role Anda tidak dapat mengubah stok barang", "error");
  const form = document.getElementById("formStockItem");
  form?.reset();
  const date = document.getElementById("stockItemOpeningDate");
  if (date) date.value = getLocalDateString();
  document.getElementById("stockItemModal")?.classList.remove("hidden");
  document.getElementById("stockItemModal")?.classList.add("flex");
};

window.closeStockItemModal = function () {
  document.getElementById("stockItemModal")?.classList.add("hidden");
  document.getElementById("stockItemModal")?.classList.remove("flex");
};

window.saveStockItem = async function (event) {
  if (!canEditOperationalData()) return showToast("Role Anda tidak dapat mengubah stok barang", "error");
  event.preventDefault();
  const name = document.getElementById("stockItemName").value.trim();
  const unit = document.getElementById("stockItemUnit").value.trim();
  const opening = Number(
    document.getElementById("stockItemOpening").value || 0,
  );
  const date =
    document.getElementById("stockItemOpeningDate").value ||
    getLocalDateString();
  if (!name || !unit || !Number.isFinite(opening) || opening < 0) return;
  const id = getInventoryDocumentId(name, unit);
  const item = {
    nama: name,
    tipe: document.getElementById("stockItemType").value || "Umum",
    satuan: unit,
    datang: opening,
    minimumStock: Number(
      document.getElementById("stockItemMinimum").value || 0,
    ),
    stockHistory:
      opening > 0
        ? [
            {
              type: "masuk",
              quantity: opening,
              stockBefore: 0,
              stockAfter: opening,
              date,
              note: "Saldo awal",
              createdAt: new Date().toISOString(),
            },
          ]
        : [],
  };
  if (!Number.isFinite(item.minimumStock) || item.minimumStock < 0)
    return showToast("Batas minimum harus bernilai nol atau lebih", "error");
  const button = event.submitter;
  if (window.appState.inventoryItems.some((entry) => String(entry.id) === id))
    return showToast(
      "Barang dan satuan tersebut sudah ada di daftar stok",
      "info",
    );
  setButtonLoading(button, true, "Menyimpan...");
  try {
    const existing = await getDoc(doc(db, "inventory_items", id));
    if (existing.exists())
      return showToast(
        "Barang dan satuan tersebut sudah ada di daftar stok",
        "info",
      );
    await setDoc(doc(db, "inventory_items", id), item);
    window.appState.inventoryItems.unshift({ id, ...item });
    renderStockTable();
    renderAdminPwaStock();
    renderAdminPwaDashboard();
    window.closeStockItemModal();
    showToast("Barang stok berhasil ditambahkan", "success");
  } catch (error) {
    showToast(error.message || "Barang stok gagal disimpan", "error");
  } finally {
    setButtonLoading(button, false);
  }
};

window.openStockMinimum = function (itemId) {
  if (!canEditOperationalData()) return showToast("Role Anda tidak dapat mengubah stok barang", "error");
  const item = window.appState.inventoryItems.find(
    (entry) => String(entry.id) === String(itemId),
  );
  if (!item) return;
  document.getElementById("stockMinimumItemId").value = item.id;
  document.getElementById("stockMinimumItemName").textContent =
    `${item.nama || item.name || "Barang"} - ${item.satuan || "unit"}`;
  document.getElementById("stockMinimumValue").value = Number(
    item.minimumStock || 0,
  );
  const modal = document.getElementById("stockMinimumModal");
  modal?.classList.remove("hidden");
  modal?.classList.add("flex");
};

window.saveStockMinimum = async function (event) {
  if (!canEditOperationalData()) return showToast("Role Anda tidak dapat mengubah stok barang", "error");
  event.preventDefault();
  const itemId = document.getElementById("stockMinimumItemId").value;
  const item = window.appState.inventoryItems.find(
    (entry) => String(entry.id) === String(itemId),
  );
  const minimumStock = Number(
    document.getElementById("stockMinimumValue").value,
  );
  if (!item || !Number.isFinite(minimumStock) || minimumStock < 0)
    return showToast("Isi batas minimum yang valid", "error");
  const button = event.submitter;
  setButtonLoading(button, true, "Menyimpan...");
  try {
    await setDoc(
      doc(db, "inventory_items", itemId),
      { minimumStock },
      { merge: true },
    );
    window.appState.inventoryItems = window.appState.inventoryItems.map(
      (entry) =>
        String(entry.id) === String(itemId)
          ? { ...entry, minimumStock }
          : entry,
    );
    renderStockTable();
    renderAdminPwaStock();
    renderAdminPwaDashboard();
    closeStockModal("stockMinimumModal");
    showToast(
      minimumStock > 0
        ? "Batas minimum stok berhasil disimpan"
        : "Peringatan minimum stok dinonaktifkan",
      "success",
    );
  } catch (error) {
    showToast(error.message || "Batas minimum stok gagal disimpan", "error");
  } finally {
    setButtonLoading(button, false);
  }
};

window.openStockUpdate = function (itemId) {
  if (!canEditOperationalData()) return showToast("Role Anda tidak dapat mengubah stok barang", "error");
  const item = window.appState.inventoryItems.find(
    (entry) => String(entry.id) === String(itemId),
  );
  if (!item) return;
  document.getElementById("stockUpdateItemId").value = item.id;
  document.getElementById("stockUpdateItemName").textContent =
    `${item.nama || item.name || "Barang"} - stok saat ini ${Number(item.datang || 0).toLocaleString("id-ID")} ${item.satuan || ""}`;
  document.getElementById("stockUpdateQuantity").value = "";
  document.getElementById("stockUpdateType").value = "masuk";
  const today = new Date();
  document.getElementById("stockUpdateDate").value =
    `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  document.getElementById("stockUpdateNote").value = "";
  document.getElementById("stockUpdateModal").classList.remove("hidden");
};

window.downloadStockReport = function () {
  const reportDate = document.getElementById("stockReportDate")?.value || "";
  if (!reportDate) {
    showToast("Pilih tanggal laporan stok", "error");
    return;
  }
  const summaryByItem = new Map();
  for (const item of window.appState.inventoryItems) {
    const dayEntries = (
      Array.isArray(item.stockHistory) ? item.stockHistory : []
    )
      .filter((entry) => String(entry.date || "") === reportDate)
      .sort((a, b) =>
        String(a.createdAt || "").localeCompare(String(b.createdAt || "")),
      );
    if (!dayEntries.length) continue;
    const first = dayEntries[0];
    const last = dayEntries[dayEntries.length - 1];
    const unit = String(item.satuan || "").trim();
    const name = String(item.nama || item.name || "Barang").trim();
    const key = `${name.toLocaleLowerCase("id-ID")}::${unit.toLocaleLowerCase("id-ID")}`;
    const opening =
      first.stockBefore != null
        ? Number(first.stockBefore)
        : first.type === "masuk"
          ? Number(first.stockAfter || 0) - Number(first.quantity || 0)
          : first.type === "keluar"
            ? Number(first.stockAfter || 0) + Number(first.quantity || 0)
            : Number(first.stockAfter || first.physicalStock || 0) -
              Number(first.difference || 0);
    const summary = summaryByItem.get(key) || {
      name,
      unit,
      opening: 0,
      incoming: 0,
      outgoing: 0,
      adjustment: 0,
      remaining: 0,
    };
    summary.opening += opening;
    summary.incoming += dayEntries.reduce(
      (sum, entry) =>
        sum + (entry.type === "masuk" ? Number(entry.quantity || 0) : 0),
      0,
    );
    summary.outgoing += dayEntries.reduce(
      (sum, entry) =>
        sum + (entry.type === "keluar" ? Number(entry.quantity || 0) : 0),
      0,
    );
    summary.adjustment += dayEntries.reduce(
      (sum, entry) =>
        sum + (entry.type === "opname" ? Number(entry.difference || 0) : 0),
      0,
    );
    const ending = last.stockAfter ?? last.physicalStock;
    summary.remaining +=
      ending == null
        ? opening + summary.incoming - summary.outgoing + summary.adjustment
        : Number(ending);
    summaryByItem.set(key, summary);
  }
  const summaries = [...summaryByItem.values()].sort((a, b) =>
    a.name.localeCompare(b.name, "id"),
  );
  if (!summaries.length) {
    showToast("Tidak ada transaksi stok pada tanggal tersebut", "info");
    return;
  }
  const date = new Date(`${reportDate}T00:00:00`);
  const dateLabel = Number.isNaN(date.getTime())
    ? reportDate
    : date.toLocaleDateString("id-ID", { dateStyle: "long" });
  const formatQty = (value) => Number(value || 0).toLocaleString("id-ID");
  const tableRows = summaries.map(
    (summary, index) =>
      `<tr><td class="center">${index + 1}</td><td>${escapeHtml(summary.name)}</td><td class="number">${formatQty(summary.opening)}</td><td class="number">${formatQty(summary.incoming)}</td><td class="number">${formatQty(summary.outgoing)}</td><td class="number">${summary.adjustment > 0 ? "+" : ""}${formatQty(summary.adjustment)}</td><td>${escapeHtml(summary.unit)}</td><td class="number"><strong>${formatQty(summary.remaining)}</strong></td></tr>`,
  );
  const reportHtml = `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>Laporan Stok ${escapeHtml(reportDate)}</title><style>@page{size:A4 landscape;margin:12mm}*{box-sizing:border-box}body{font:10px Arial,sans-serif;color:#111}h1{font-size:16px;text-align:center;margin:0 0 5px}.date{text-align:center;margin:0 0 16px;font-size:11px}table{width:100%;border-collapse:collapse;font-size:10px}th,td{border:1px solid #222;padding:7px 6px;vertical-align:top}th{background:#d9edf7;text-align:center;font-weight:bold}.number{text-align:right;white-space:nowrap}.center{text-align:center}tr{break-inside:avoid}@media print{thead{display:table-header-group}}</style></head><body><h1>LAPORAN STOK BARANG</h1><p class="date">Tanggal: ${escapeHtml(dateLabel)}</p><table><thead><tr><th>No.</th><th>Nama Barang</th><th>Barang Awal</th><th>Barang Masuk</th><th>Barang Keluar</th><th>Penyesuaian Opname</th><th>Satuan</th><th>Sisa</th></tr></thead><tbody>${tableRows.join("")}</tbody></table><script>window.addEventListener('load',()=>setTimeout(()=>window.print(),200));</script></body></html>`;
  const reportWindow = window.open("", "_blank");
  if (!reportWindow) {
    showToast("Izinkan pop-up browser untuk membuat PDF laporan", "error");
    return;
  }
  reportWindow.document.open();
  reportWindow.document.write(reportHtml);
  reportWindow.document.close();
  showToast(`${summaries.length} barang dirangkum dalam tabel PDF`, "success");
};

window.openStocktakeReport = function () {
  const records = window.appState.inventoryItems
    .flatMap((item) =>
      (Array.isArray(item.stockHistory) ? item.stockHistory : [])
        .filter((entry) => entry.type === "opname")
        .map((entry) => ({ item, entry })),
    )
    .sort((a, b) =>
      String(b.entry.createdAt || b.entry.date || "").localeCompare(
        String(a.entry.createdAt || a.entry.date || ""),
      ),
    );
  const list = document.getElementById("stocktakeReportList");
  if (!list) return;
  list.innerHTML = records.length
    ? records
        .map(({ item, entry }) => {
          const date = entry.date ? new Date(`${entry.date}T00:00:00`) : null;
          const dateText =
            date && !Number.isNaN(date.getTime())
              ? date.toLocaleDateString("id-ID", { dateStyle: "medium" })
              : "Tanggal tidak tersedia";
          const diff = Number(entry.difference || 0);
          const diffText = `${diff > 0 ? "+" : ""}${diff.toLocaleString("id-ID")} ${item.satuan || ""}`;
          const diffClass =
            diff < 0
              ? "text-rose-700"
              : diff > 0
                ? "text-emerald-700"
                : "text-slate-600";
          return `<article class="rounded-xl border border-slate-200 p-4"><div class="flex flex-wrap items-start justify-between gap-2"><div><h4 class="text-sm font-bold text-slate-800">${escapeHtml(item.nama || item.name || "Barang")}</h4><p class="mt-1 text-[11px] text-slate-500">${escapeHtml(dateText)}${entry.recordedBy ? `  -  ${escapeHtml(entry.recordedBy)}` : ""}</p></div><strong class="text-sm ${diffClass}">${escapeHtml(diffText)}</strong></div><div class="mt-3 grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 text-[11px]"><p class="text-slate-500">Sistem<strong class="mt-1 block text-slate-700">${Number(entry.stockBefore ?? 0).toLocaleString("id-ID")} ${escapeHtml(item.satuan || "")}</strong></p><p class="text-slate-500">Fisik<strong class="mt-1 block text-slate-700">${Number(entry.physicalStock ?? entry.stockAfter ?? 0).toLocaleString("id-ID")} ${escapeHtml(item.satuan || "")}</strong></p></div><p class="mt-2 text-xs text-slate-600"><strong>Catatan:</strong> ${escapeHtml(entry.note || "Tidak ada selisih")}</p></article>`;
        })
        .join("")
    : '<div class="rounded-xl bg-slate-50 p-8 text-center text-sm text-slate-400">Belum ada catatan stok opname.</div>';
  const modal = document.getElementById("stocktakeReportModal");
  modal?.classList.remove("hidden");
  modal?.classList.add("flex");
};

window.openStocktake = function (itemId) {
  if (!canEditOperationalData()) return showToast("Role Anda tidak dapat mengubah stok barang", "error");
  const item = window.appState.inventoryItems.find(
    (entry) => String(entry.id) === String(itemId),
  );
  if (!item) return;
  const balance = Number(item.datang || 0);
  document.getElementById("stocktakeItemId").value = item.id;
  document.getElementById("stocktakeItemName").textContent =
    `${item.nama || item.name || "Barang"}  -  satuan ${item.satuan || "unit"}`;
  document.getElementById("stocktakeSystemBalance").value =
    `${balance.toLocaleString("id-ID")} ${item.satuan || ""}`;
  document.getElementById("stocktakePhysicalBalance").value = balance;
  document.getElementById("stocktakeDate").value = getLocalDateString();
  document.getElementById("stocktakeNote").value = "";
  updateStocktakeDifference();
  const modal = document.getElementById("stocktakeModal");
  modal?.classList.remove("hidden");
  modal?.classList.add("flex");
};

window.updateStocktakeDifference = function () {
  const system = Number(
    window.appState.inventoryItems.find(
      (item) =>
        String(item.id) ===
        String(document.getElementById("stocktakeItemId")?.value),
    )?.datang || 0,
  );
  const physical = Number(
    document.getElementById("stocktakePhysicalBalance")?.value || 0,
  );
  const difference = physical - system;
  const output = document.getElementById("stocktakeDifference");
  const card = document.getElementById("stocktakeDifferenceCard");
  if (output) {
    const sign = difference > 0 ? "+" : "";
    output.textContent = `${sign}${difference.toLocaleString("id-ID")} (fisik  -  sistem)`;
    output.className = `mt-1 text-sm font-extrabold ${difference < 0 ? "text-rose-700" : difference > 0 ? "text-emerald-700" : "text-slate-700"}`;
  }
  if (card)
    card.className = `rounded-xl p-3 ${difference === 0 ? "bg-slate-50" : "bg-amber-50"}`;
  const hint = document.getElementById("stocktakeNoteHint");
  if (hint)
    hint.textContent =
      difference === 0
        ? "Tidak ada selisih. Catatan bersifat opsional."
        : "Catatan wajib diisi untuk menjelaskan selisih stok.";
  return difference;
};

window.submitStocktake = async function (event) {
  if (!canEditOperationalData()) return showToast("Role Anda tidak dapat mengubah stok barang", "error");
  event.preventDefault();
  const itemId = document.getElementById("stocktakeItemId").value;
  const item = window.appState.inventoryItems.find(
    (entry) => String(entry.id) === String(itemId),
  );
  const physical = Number(
    document.getElementById("stocktakePhysicalBalance").value,
  );
  const date = document.getElementById("stocktakeDate").value;
  const note = document.getElementById("stocktakeNote").value.trim();
  if (!item || !Number.isFinite(physical) || physical < 0 || !date) return;
  const system = Number(item.datang || 0);
  const difference = physical - system;
  if (difference !== 0 && !note) {
    showToast("Catatan alasan wajib diisi karena ada selisih stok", "error");
    document.getElementById("stocktakeNote").focus();
    return;
  }
  const updatedItem = {
    ...item,
    datang: physical,
    stockHistory: [
      ...(Array.isArray(item.stockHistory) ? item.stockHistory : []),
      {
        type: "opname",
        quantity: Math.abs(difference),
        difference,
        physicalStock: physical,
        date,
        note,
        stockBefore: system,
        stockAfter: physical,
        recordedBy:
          window.appState.user?.email || window.appState.user?.uid || "",
        createdAt: new Date().toISOString(),
      },
    ],
  };
  const button = document.getElementById("stocktakeSubmitButton");
  setButtonLoading(button, true, "Menyimpan...");
  try {
    await setDoc(doc(db, "inventory_items", String(itemId)), updatedItem);
    window.appState.inventoryItems = window.appState.inventoryItems.map(
      (entry) => (String(entry.id) === String(itemId) ? updatedItem : entry),
    );
    renderStockTable();
    renderAdminPwaStock();
    renderAdminPwaDashboard();
    updateDashboardMetrics();
    closeStockModal("stocktakeModal");
    showToast(
      difference === 0
        ? "Stok opname tersimpan, tidak ada selisih"
        : `Stok opname tersimpan  -  selisih ${difference > 0 ? "+" : ""}${difference.toLocaleString("id-ID")} ${item.satuan || ""}`,
      "success",
    );
  } catch (error) {
    showToast(
      error.message || "Stok opname gagal disimpan ke Firestore",
      "error",
    );
  } finally {
    setButtonLoading(button, false);
  }
};

window.submitStockUpdate = async function (event) {
  if (!canEditOperationalData()) return showToast("Role Anda tidak dapat mengubah stok barang", "error");
  event.preventDefault();
  const itemId = document.getElementById("stockUpdateItemId").value;
  const item = window.appState.inventoryItems.find(
    (entry) => String(entry.id) === String(itemId),
  );
  const quantity = Number(document.getElementById("stockUpdateQuantity").value);
  if (!item || !Number.isFinite(quantity) || quantity <= 0) return;
  const type = document.getElementById("stockUpdateType").value;
  const currentStock = Number(item.datang || 0);
  if (type === "keluar" && quantity > currentStock) {
    showToast(
      `Stok tidak cukup. Saldo saat ini ${currentStock.toLocaleString("id-ID")} ${item.satuan || ""}.`,
      "error",
    );
    return;
  }
  const date = document.getElementById("stockUpdateDate").value;
  const note = document.getElementById("stockUpdateNote").value.trim();
  if (!date) {
    showToast("Pilih tanggal transaksi stok", "error");
    return;
  }
  const stockAfter = currentStock + (type === "masuk" ? quantity : -quantity);
  const updatedItem = {
    ...item,
    datang: stockAfter,
    stockHistory: [
      ...(Array.isArray(item.stockHistory) ? item.stockHistory : []),
      {
        type,
        quantity,
        date,
        note,
        stockBefore: currentStock,
        stockAfter,
        createdAt: new Date().toISOString(),
      },
    ],
  };
  const saveButton =
    document.getElementById("adminPwaStockSaveButton") || event.submitter;
  setButtonLoading(saveButton, true, "Menyimpan...");
  try {
    await setDoc(doc(db, "inventory_items", String(itemId)), updatedItem);
    window.appState.inventoryItems = window.appState.inventoryItems.map(
      (entry) => (String(entry.id) === String(itemId) ? updatedItem : entry),
    );
    renderStockTable();
    renderAdminPwaStock();
    renderAdminPwaDashboard();
    updateDashboardMetrics();
    showToast(`Transaksi barang ${type} berhasil disimpan`, "success");
  } catch (error) {
    const index = window.appState.inventoryItems.findIndex(
      (entry) => String(entry.id) === String(itemId),
    );
    if (index >= 0) window.appState.inventoryItems[index] = updatedItem;
    renderStockTable();
    renderAdminPwaStock();
    renderAdminPwaDashboard();
    showToast(
      "Stok diperbarui di perangkat ini; gagal tersimpan ke server",
      "error",
    );
  } finally {
    setButtonLoading(saveButton, false);
  }
  closeStockModal("stockUpdateModal");
};

window.openStockHistory = function (itemId) {
  const item = window.appState.inventoryItems.find(
    (entry) => String(entry.id) === String(itemId),
  );
  if (!item) return;
  document.getElementById("stockHistoryItemName").textContent =
    item.nama || item.name || "Barang";
  const historyList = document.getElementById("stockHistoryList");
  const history = Array.isArray(item.stockHistory)
    ? [...item.stockHistory]
    : [];
  history.sort((a, b) =>
    String(b.createdAt || b.date).localeCompare(String(a.createdAt || a.date)),
  );
  historyList.innerHTML = history.length
    ? history
        .map((entry) => {
          const date = entry.date ? new Date(`${entry.date}T00:00:00`) : null;
          const displayDate =
            date && !Number.isNaN(date.getTime())
              ? date.toLocaleDateString("id-ID", { dateStyle: "medium" })
              : "Tanggal tidak tersedia";
          const isStocktake = entry.type === "opname";
          const type = entry.type === "keluar" ? "keluar" : "masuk";
          const sign = type === "masuk" ? "+" : "-";
          const amountColor = isStocktake
            ? Number(entry.difference || 0) < 0
              ? "text-rose-700"
              : Number(entry.difference || 0) > 0
                ? "text-emerald-700"
                : "text-slate-600"
            : type === "masuk"
              ? "text-emerald-700"
              : "text-rose-700";
          const typeLabel = isStocktake
            ? "Stok Opname"
            : type === "masuk"
              ? "Barang Masuk"
              : "Barang Keluar";
          const recordedAt = entry.createdAt ? new Date(entry.createdAt) : null;
          const recordedText =
            recordedAt && !Number.isNaN(recordedAt.getTime())
              ? recordedAt.toLocaleString("id-ID", {
                  dateStyle: "medium",
                  timeStyle: "short",
                })
              : "Waktu pencatatan tidak tersedia";
          if (isStocktake) {
            const delta = Number(entry.difference || 0);
            const deltaText = `${delta > 0 ? "+" : ""}${delta.toLocaleString("id-ID")} ${item.satuan || ""}`;
            return `<article class="rounded-xl border border-indigo-100 bg-white p-4 shadow-sm"><div class="flex flex-wrap items-start justify-between gap-3"><div><span class="block text-xs font-semibold text-slate-700">Tanggal opname: ${escapeHtml(displayDate)}</span><span class="mt-1 block text-[10px] text-slate-400">Dicatat: ${escapeHtml(recordedText)}${entry.recordedBy ? `  -  ${escapeHtml(entry.recordedBy)}` : ""}</span><span class="mt-2 inline-block text-[10px] font-bold uppercase text-indigo-700">Stok Opname</span></div><strong class="text-sm ${amountColor}">Selisih ${escapeHtml(deltaText)}</strong></div><div class="mt-3 grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 text-[11px]"><p class="text-slate-500">Saldo sistem <strong class="block text-slate-700">${Number(entry.stockBefore ?? 0).toLocaleString("id-ID")} ${escapeHtml(item.satuan || "")}</strong></p><p class="text-slate-500">Hasil fisik <strong class="block text-slate-700">${Number(entry.physicalStock ?? entry.stockAfter ?? 0).toLocaleString("id-ID")} ${escapeHtml(item.satuan || "")}</strong></p></div>${entry.note ? `<p class="mt-3 text-xs text-slate-500"><span class="font-semibold">Catatan:</span> ${escapeHtml(entry.note)}</p>` : ""}</article>`;
          }
          return `<article class="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><div class="flex flex-wrap items-start justify-between gap-3"><div><span class="block text-xs font-semibold text-slate-700">Tanggal transaksi: ${escapeHtml(displayDate)}</span><span class="block text-[10px] text-slate-400 mt-1">Dicatat: ${escapeHtml(recordedText)}</span><span class="inline-block mt-2 text-[10px] font-bold uppercase ${amountColor}">${typeLabel}</span></div><strong class="text-sm ${amountColor}">${sign}${Number(entry.quantity || 0).toLocaleString("id-ID")} ${escapeHtml(item.satuan || "")}</strong></div>${entry.note ? `<p class="text-xs text-slate-500 mt-3"><span class="font-semibold">Catatan:</span> ${escapeHtml(entry.note)}</p>` : ""}</article>`;
        })
        .join("")
    : `<p class="py-8 text-center text-sm text-slate-400">Belum ada riwayat perubahan stok.</p>`;
  document.getElementById("stockHistoryModal").classList.remove("hidden");
  document.getElementById("stockHistoryModal").classList.add("flex");
};

window.filterBarangTable = renderBarangTable;

window.exportBarangReport = function () {
  const searchTerm = (document.getElementById("searchBarang")?.value || "")
    .trim()
    .toLocaleLowerCase("id-ID");
  const filterTipe =
    document.getElementById("filterTipeBarang")?.value || "ALL";
  const dateFrom =
    document.getElementById("filterTanggalMulaiBarang")?.value || "";
  const dateTo =
    document.getElementById("filterTanggalAkhirBarang")?.value || "";
  const filtered = getCurrentBarangItems().filter((item) => {
    const name = (item.nama || item.name || "").toLocaleLowerCase("id-ID");
    const date = String(item.tanggal || "");
    return (
      name.includes(searchTerm) &&
      (filterTipe === "ALL" || item.tipe === filterTipe) &&
      (!dateFrom || date >= dateFrom) &&
      (!dateTo || date <= dateTo)
    );
  });
  if (!filtered.length)
    return showToast("Tidak ada data untuk diekspor", "error");
  const columns = [
    "ID",
    "Nama Barang",
    "Tanggal",
    "Tipe",
    "Harga",
    "Satuan",
    "Kebutuhan",
    "Datang",
    "Status Admin",
    "Status Pengelola",
  ];
  const escapeCell = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;
  const rows = filtered.map((item) => [
    item.id,
    item.nama || item.name,
    item.tanggal,
    item.tipe,
    item.harga,
    item.satuan,
    item.kebutuhan,
    getItemReceivedQuantity(item),
    item.statusAdmin || "Pending",
    item.statusSuperAdmin || "Pending",
  ]);
  const csv =
    "\uFEFF" +
    [columns, ...rows].map((row) => row.map(escapeCell).join(",")).join("\r\n");
  const blobUrl = URL.createObjectURL(
    new Blob([csv], { type: "text/csv;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = blobUrl;
  link.download = `laporan-${isOperationalPage() ? "barang-operasional" : "barang"}-${getLocalDateString()}.csv`;
  link.click();
  URL.revokeObjectURL(blobUrl);
  showToast(
    `${filtered.length} data ${isOperationalPage() ? "barang operasional" : "barang"} berhasil diekspor`,
    "success",
  );
};

window.openRabModal = function () {
  if (isOperationalPage()) return;
  const today = getLocalDateString();
  const date = new Date();
  document.getElementById("rabDate").value = today;
  document.getElementById("rabStartDate").value = today;
  document.getElementById("rabEndDate").value = today;
  document.getElementById("rabMonth").value = String(date.getMonth() + 1);
  document.getElementById("rabMonthYear").value = String(date.getFullYear());
  document.getElementById("rabYear").value = String(date.getFullYear());
  updateRabPeriodFields();
  const modal = document.getElementById("modalRab");
  modal.classList.remove("hidden");
  modal.classList.add("flex");
};

window.closeRabModal = function () {
  const modal = document.getElementById("modalRab");
  modal?.classList.add("hidden");
  modal?.classList.remove("flex");
};

window.updateRabPeriodFields = function () {
  const type = document.getElementById("rabPeriodType")?.value || "daily";
  document
    .getElementById("rabDailyFields")
    ?.classList.toggle("hidden", type !== "daily");
  document
    .getElementById("rabWeeklyFields")
    ?.classList.toggle("hidden", type !== "weekly");
  document
    .getElementById("rabWeeklyFields")
    ?.classList.toggle("grid", type === "weekly");
  document
    .getElementById("rabMonthlyFields")
    ?.classList.toggle("hidden", type !== "monthly");
  document
    .getElementById("rabMonthlyFields")
    ?.classList.toggle("grid", type === "monthly");
  document
    .getElementById("rabYearlyFields")
    ?.classList.toggle("hidden", type !== "yearly");
};

window.downloadRab = function (event) {
  event.preventDefault();
  if (isOperationalPage()) return;
  if (!window.appState.menusLoaded)
    return showToast(
      "Data menu dari Firebase masih dimuat. Coba unduh RAB kembali sebentar lagi.",
      "info",
    );
  const type = document.getElementById("rabPeriodType").value;
  let startDate = "";
  let endDate = "";
  let periodLabel = "";
  if (type === "daily") {
    startDate = endDate = document.getElementById("rabDate").value;
    if (!startDate)
      return showToast("Pilih tanggal laporan terlebih dahulu", "error");
    periodLabel = `Harian ${formatDateID(startDate)}`;
  } else if (type === "weekly") {
    startDate = document.getElementById("rabStartDate").value;
    endDate = document.getElementById("rabEndDate").value;
    if (!startDate || !endDate || endDate < startDate)
      return showToast("Rentang tanggal RAB mingguan tidak valid", "error");
    periodLabel = `Mingguan ${formatDateID(startDate)} - ${formatDateID(endDate)}`;
  } else if (type === "monthly") {
    const year = document.getElementById("rabMonthYear").value;
    const month = String(document.getElementById("rabMonth").value).padStart(
      2,
      "0",
    );
    if (!/^\d{4}$/.test(year))
      return showToast("Tahun laporan tidak valid", "error");
    startDate = `${year}-${month}-01`;
    endDate = `${year}-${month}-${new Date(Number(year), Number(month), 0).getDate()}`;
    periodLabel = `Bulanan ${new Date(Number(year), Number(month) - 1, 1).toLocaleDateString("id-ID", { month: "long", year: "numeric" })}`;
  } else {
    const year = document.getElementById("rabYear").value;
    if (!/^\d{4}$/.test(year))
      return showToast("Tahun laporan tidak valid", "error");
    startDate = `${year}-01-01`;
    endDate = `${year}-12-31`;
    periodLabel = `Tahunan ${year}`;
  }
  if (!startDate || !endDate)
    return showToast("Pilih tanggal laporan terlebih dahulu", "error");

  const items = window.appState.barang
    .filter(
      (item) =>
        String(item.tanggal || "") >= startDate &&
        String(item.tanggal || "") <= endDate,
    )
    .sort(
      (a, b) =>
        String(a.tanggal || "").localeCompare(String(b.tanggal || "")) ||
        String(a.nama || a.name || "").localeCompare(
          String(b.nama || b.name || ""),
          "id",
        ),
    );
  const menusForPeriod = window.appState.menus
    .filter(
      (menu) =>
        String(menu.tanggal || "") >= startDate &&
        String(menu.tanggal || "") <= endDate,
    )
    .sort(
      (a, b) =>
        String(a.tanggal || "").localeCompare(String(b.tanggal || "")) ||
        String(a.namaMenu || "").localeCompare(String(b.namaMenu || ""), "id"),
    );
  if (!window.appState.pmDailyHistoryLoaded)
    return showToast("Rekap PM masih dimuat. Coba unduh RAB kembali sebentar lagi.", "info");
  if (window.appState.pmDailyHistoryError)
    return showToast(window.appState.pmDailyHistoryError, "error");
  const pmDetailsForPeriod = (window.appState.pmDailyHistory || [])
    .filter((record) => {
      const date = String(record.date || record.id || "").slice(0, 10);
      return date >= startDate && date <= endDate;
    })
    .flatMap((record) => (Array.isArray(record.pmDetails) ? record.pmDetails : []));
  if (!pmDetailsForPeriod.length)
    return showToast("Belum ada rekap PM tersimpan pada rentang tanggal laporan.", "error");
  const pmTotals = new Map();
  pmDetailsForPeriod.forEach((detail) => {
    const key = String(detail.pmId || detail.nama || "pm-tanpa-id");
    const current = pmTotals.get(key) || {
      pmId: key,
      nama: detail.nama || "PM tanpa nama",
      jenis: detail.jenis || "PM",
      totalPenerima: 0,
      jumlahSampel: 0,
      porsiBesar: 0,
      porsiKecil: 0,
    };
    current.totalPenerima += Number(detail.totalPenerima || 0);
    current.jumlahSampel += Number(detail.jumlahSampel || 0);
    current.porsiBesar += Number(detail.porsiBesar || 0);
    current.porsiKecil += Number(detail.porsiKecil || 0);
    pmTotals.set(key, current);
  });
  const activePMs = [...pmTotals.values()].sort((a, b) => a.nama.localeCompare(b.nama, "id"));
  const porsiBesar = activePMs.reduce((sum, pm) => sum + pm.porsiBesar, 0);
  const porsiKecil = activePMs.reduce((sum, pm) => sum + pm.porsiKecil, 0);
  const totalPagu = porsiBesar * 10000 + porsiKecil * 8000;
  const formatMoney = (value) =>
    `Rp ${Number(value || 0).toLocaleString("id-ID")}`;
  const safe = (value) =>
    String(value ?? "").replace(
      /[&<>"']/g,
      (char) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[char],
    );
  const generatedAt = new Date().toLocaleString("id-ID", {
    dateStyle: "long",
    timeStyle: "short",
  });
  const totalBarang = items.reduce(
    (sum, item) => sum + Number(item.kebutuhan || 0) * Number(item.harga || 0),
    0,
  );
  const rows = items.length
    ? items
        .map((item, index) => {
          const quantity = Number(item.kebutuhan || 0);
          const unitPrice = Number(item.harga || 0);
          return `<tr><td>${index + 1}</td><td>${safe(item.nama || item.name || "-")}</td><td class="number">${quantity.toLocaleString("id-ID")}</td><td>${safe(item.satuan || "-")}</td><td class="number">${formatMoney(unitPrice)}</td><td class="number">${formatMoney(quantity * unitPrice)}</td><td>${safe(item.keterangan || "")}</td></tr>`;
        })
        .join("")
    : '<tr><td colspan="7" class="empty">Tidak ada data barang dalam periode ini.</td></tr>';
  const menuRows = menusForPeriod.length
    ? menusForPeriod
        .map(
          (menu) =>
            `<tr><td>${safe(formatDateID(menu.tanggal || ""))}</td><td>${safe(menu.namaMenu || "-")}</td><td class="number">${safe(menu.energi ?? "-")}</td><td class="number">${safe(menu.protein ?? "-")}</td><td class="number">${safe(menu.lemak ?? "-")}</td><td class="number">${safe(menu.karbohidrat ?? "-")}</td><td class="number">${safe(menu.serat ?? "-")}</td></tr>`,
        )
        .join("")
    : '<tr><td colspan="7" class="empty">Belum ada menu tersimpan di database pada periode ini.</td></tr>';
  const menuReportTable = `<h2>MENU DAN KANDUNGAN GIZI</h2><table><thead><tr><th>TANGGAL</th><th>NAMA MENU</th><th>ENERGI (kkal)</th><th>PROTEIN (g)</th><th>LEMAK (g)</th><th>KARBOHIDRAT (g)</th><th>SERAT (g)</th></tr></thead><tbody>${menuRows}</tbody></table>`;
  const pmRows =
    activePMs
      .map((pm) => {
        const totalPortions = pm.porsiBesar + pm.porsiKecil;
        const total = pm.porsiBesar * 10000 + pm.porsiKecil * 8000;
        return `<tr><td>${safe(pm.nama)}</td><td>${safe(pm.jenis)} · Besar ${pm.porsiBesar.toLocaleString("id-ID")} · Kecil ${pm.porsiKecil.toLocaleString("id-ID")} · Sampel ${pm.jumlahSampel.toLocaleString("id-ID")}</td><td class="number">${(pm.totalPenerima + pm.jumlahSampel).toLocaleString("id-ID")}</td><td class="number">-</td><td class="number">${formatMoney(total)}</td></tr>`;
      })
      .join("") ||
    '<tr><td colspan="5" class="empty">Tidak ada rincian PM pada rekap tanggal yang dipilih.</td></tr>';
  const kitchenProfile = getKitchenProfile();
  const kitchenName = safe(
    kitchenProfile.kitchenName || "SPPG Ogan Ilir Pemulutan Muara Dua",
  );
  const periodDateLabel =
    type === "daily"
      ? formatDateID(startDate)
      : `${formatDateID(startDate)} - ${formatDateID(endDate)}`;
  const reportHtml = `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>RAB MBG - ${safe(periodLabel)}</title><style>@page{size:A4 landscape;margin:13mm}*{box-sizing:border-box}body{font:12px Arial,sans-serif;color:#111}h1{font-size:15px;margin:0;text-align:center;font-weight:700}h2{font-size:13px;margin:18px 0 6px}.header{text-align:center;line-height:1.4;margin-bottom:10px}.header .date{margin-top:4px}.menu{text-align:center;font-weight:bold;margin:8px 0}table{width:100%;border-collapse:collapse;font-size:10px}th,td{padding:5px 7px;border:1px solid #111;text-align:left}th{background:#58c5e6;text-align:center}.number{text-align:right;white-space:nowrap}.center{text-align:center}.total-row td{font-weight:bold}.summary{width:70%;margin-left:auto;margin-top:15px}.summary th{background:#fff}.signatures{display:flex;justify-content:flex-end;gap:70px;margin:38px 35px 0}.sign{min-width:160px;text-align:center}.sign-space{height:55px}.note{font-size:9px;margin-top:12px;color:#475569}@media print{tr{break-inside:avoid}}</style></head><body><div class="header"><h1>${kitchenName.toLocaleUpperCase("id-ID")}</h1><strong>YAYASAN KEMALA BHAYANGKARI</strong><div class="date">HARI : ${safe(periodDateLabel)}</div><div class="menu">RAB ${safe(periodLabel)}</div></div>${menuReportTable}<table><thead><tr><th style="width:5%">No.</th><th style="width:22%">URAIAN</th><th style="width:15%">QTY</th><th style="width:18%">SATUAN</th><th style="width:18%">Harga</th><th style="width:18%">Total HARGA</th><th style="width:18%">KETERANGAN</th></tr></thead><tbody>${rows}<tr class="total-row"><td colspan="5" class="number">Total</td><td class="number">${formatMoney(totalBarang)}</td><td></td></tr></tbody></table><h2>RINCIAN PORSI DAN PAGU PM</h2><table><thead><tr><th style="width:28%">PENERIMA MANFAAT</th><th style="width:30%">PORSI / KATEGORI</th><th style="width:14%">JUMLAH PENERIMA</th><th style="width:14%">PAGU</th><th style="width:14%">TOTAL</th></tr></thead><tbody>${pmRows}<tr class="total-row"><td colspan="2" class="number">Total</td><td class="number">${(porsiBesar + porsiKecil).toLocaleString("id-ID")}</td><td></td><td class="number">${formatMoney(totalPagu)}</td></tr></tbody></table><table class="summary"><tbody><tr><td>Total Belanja Barang</td><td class="number">${formatMoney(totalBarang)}</td></tr><tr><td>Total Pagu PM</td><td class="number">${formatMoney(totalPagu)}</td></tr><tr class="total-row"><td>Grand Total RAB</td><td class="number">${formatMoney(totalBarang + totalPagu)}</td></tr></tbody></table><div class="note">Rincian jumlah mengikuti kategori penerima pada setiap PM: siswa/guru untuk sekolah, guru/tendik dan siswa TK, serta Bumil/Busui/Balita untuk B3. Tarif porsi besar Rp10.000 dan porsi kecil Rp8.000. Belanja barang dihitung dari jumlah kebutuhan × harga satuan.</div><div class="signatures"><div class="sign">Mengetahui<div class="sign-space"></div>(................................)</div><div class="sign">Disusun oleh<div class="sign-space"></div>(................................)</div></div><script>window.addEventListener('load',()=>setTimeout(()=>window.print(),250));</script></body></html>`;
  const reportWindow = window.open("", "_blank");
  if (!reportWindow)
    return showToast(
      "Izinkan pop-up browser untuk membuka dan mengunduh RAB",
      "error",
    );
  reportWindow.document.open();
  reportWindow.document.write(reportHtml);
  reportWindow.document.close();
  const grandTotalRow = [
    ...reportWindow.document.querySelectorAll(".summary tr"),
  ].find((row) => row.cells[0]?.textContent.trim() === "Grand Total RAB");
  if (grandTotalRow?.cells[1])
    grandTotalRow.cells[1].textContent = formatMoney(totalPagu - totalBarang);
  const reportHeader = reportWindow.document.querySelector(".header");
  const foundationHeader = reportHeader?.querySelector("strong");
  if (foundationHeader) {
    foundationHeader.textContent = kitchenProfile.foundationName || "";
    foundationHeader.hidden = !kitchenProfile.foundationName;
  }
  if (
    reportHeader &&
    (kitchenProfile.leftLogoDataUrl || kitchenProfile.foundationLogoDataUrl) &&
    /^data:image\/(?:webp|png|jpeg);base64,/i.test(
      kitchenProfile.leftLogoDataUrl || kitchenProfile.foundationLogoDataUrl,
    )
  ) {
    const logo = reportWindow.document.createElement("img");
    logo.className = "header-logo";
    logo.src =
      kitchenProfile.leftLogoDataUrl || kitchenProfile.foundationLogoDataUrl;
    logo.alt = "Logo kiri";
    reportHeader.insertBefore(logo, reportHeader.firstChild);
  }
  if (
    reportHeader &&
    kitchenProfile.rightLogoDataUrl &&
    /^data:image\/(?:webp|png|jpeg);base64,/i.test(
      kitchenProfile.rightLogoDataUrl,
    )
  ) {
    const logo = reportWindow.document.createElement("img");
    logo.className = "header-logo header-logo-right";
    logo.src = kitchenProfile.rightLogoDataUrl;
    logo.alt = "Logo kanan";
    reportHeader.appendChild(logo);
  }
  if (reportHeader && kitchenProfile.kitchenAddress) {
    const address = reportWindow.document.createElement("div");
    address.className = "header-detail";
    address.textContent = kitchenProfile.kitchenAddress;
    reportHeader.insertBefore(address, reportHeader.querySelector(".date"));
  }
  if (reportHeader && kitchenProfile.kitchenPhone) {
    const contact = reportWindow.document.createElement("div");
    contact.className = "header-detail";
    contact.textContent = `Kontak: ${kitchenProfile.kitchenPhone}`;
    reportHeader.insertBefore(contact, reportHeader.querySelector(".date"));
  }
  const reportStyle = reportWindow.document.querySelector("style");
  if (reportStyle)
    reportStyle.textContent +=
      ".header{position:relative;padding:4px 86px 8px;min-height:76px}.header-logo{position:absolute;left:4px;top:2px;width:72px;height:72px;object-fit:contain}.header-logo-right{left:auto;right:4px}.header-detail{font-size:10px;line-height:1.3;margin-top:2px}";
  closeRabModal();
};

function renderSupplierTable() {
  const tbody = document.getElementById("supplierTableBody");
  if (!tbody) return;
  const canManage = canEditOperationalData();
  document.querySelector('button[onclick="openModalSupplier()"]')?.classList.toggle("hidden", !canManage);

  if (!window.appState.suppliersLoaded) {
    tbody.innerHTML = `<tr><td colspan="6" class="px-5 py-10 text-center"><span class="inline-flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-700"><i class="fa-solid fa-spinner fa-spin"></i>Memuat data supplier dari Firebase...</span></td></tr>`;
    return;
  }

  if (!window.appState.suppliers.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="text-center py-8 text-slate-400">Belum ada data supplier</td></tr>`;
    return;
  }

  tbody.innerHTML = window.appState.suppliers
    .map(
      (sup) => `
        <tr class="hover:bg-slate-50/80 transition-colors">
          <td class="py-3.5 px-5 font-bold text-slate-800">${sup.nama || "-"}</td>
          <td class="py-3.5 px-5 font-medium text-slate-600">${sup.kontak || "-"}</td>
          <td class="py-3.5 px-5 text-slate-600 max-w-xs truncate">${sup.alamat || "-"}</td>
          <td class="py-3.5 px-5">
            <span class="px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">${sup.kategori || "Umum"}</span>
          </td>
          <td class="py-3.5 px-5">
            <div class="text-xs">
              <p class="font-bold text-slate-800">${sup.namaBank || "-"} : ${sup.noRekening || "-"}</p>
              <p class="text-[10px] text-slate-400">a.n ${sup.namaRekening || "-"}</p>
            </div>
          </td>
          <td class="py-3.5 px-5 text-right space-x-1">
            ${canManage ? `
            <button onclick="editSupplier('${sup.id}')" class="p-2 text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors" title="Edit Supplier">
              <i class="fa-solid fa-pen-to-square"></i>
            </button>
            <button onclick="promptDelete('supplier', '${sup.id}', '${sup.nama}')" class="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors" title="Hapus Supplier">
              <i class="fa-solid fa-trash-can"></i>
            </button>
            ` : ""}
          </td>
        </tr>
      `,
    )
    .join("");
}

function updateMenuPhotoPreview(dataUrl = "", sizeBytes = 0, removed = false) {
  menuPhotoDataUrl = dataUrl;
  menuPhotoSizeBytes = Number(sizeBytes) || 0;
  menuPhotoRemoved = removed;
  const preview = document.getElementById("menuPhotoPreview");
  const removeButton = document.getElementById("menuPhotoRemove");
  const status = document.getElementById("menuPhotoStatus");
  if (preview) {
    preview.src = dataUrl;
    preview.classList.toggle("hidden", !dataUrl);
  }
  removeButton?.classList.toggle("hidden", !dataUrl);
  if (status)
    status.textContent = dataUrl
      ? `Foto siap disimpan (${Math.max(1, Math.ceil(menuPhotoSizeBytes / 1024))} KB).`
      : removed
        ? "Foto menu akan dihapus saat disimpan."
        : "JPG, PNG, atau WebP. Foto akan dikompres otomatis.";
}

window.handleMenuPhotoChange = async function (input) {
  const file = input.files?.[0];
  if (!file) return;
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    input.value = "";
    showToast("Pilih foto menu dalam format JPG, PNG, atau WebP", "error");
    return;
  }
  if (file.size > 20 * 1024 * 1024) {
    input.value = "";
    showToast("Ukuran foto asli maksimal 20 MB", "error");
    return;
  }
  const requestVersion = ++menuPhotoRequestVersion;
  menuPhotoProcessing = true;
  const status = document.getElementById("menuPhotoStatus");
  if (status)
    status.innerHTML =
      '<i class="fa-solid fa-spinner fa-spin mr-1"></i>Mengompres foto menu...';
  try {
    const compressed = await compressArrivalPhoto(file);
    if (requestVersion !== menuPhotoRequestVersion) return;
    menuPhotoProcessing = false;
    updateMenuPhotoPreview(compressed.dataUrl, compressed.sizeBytes);
  } catch (error) {
    if (requestVersion !== menuPhotoRequestVersion) return;
    menuPhotoProcessing = false;
    input.value = "";
    if (status)
      status.textContent = error.message || "Foto menu gagal diproses.";
    showToast(error.message || "Foto menu gagal diproses", "error");
  }
};

window.removeMenuPhoto = function () {
  menuPhotoRequestVersion += 1;
  menuPhotoProcessing = false;
  const input = document.getElementById("menuFoto");
  if (input) input.value = "";
  updateMenuPhotoPreview("", 0, true);
};

function updateMenuSmallPhotoPreview(dataUrl = "", sizeBytes = 0, removed = false) {
  menuSmallPhotoDataUrl = dataUrl;
  menuSmallPhotoSizeBytes = Number(sizeBytes) || 0;
  menuSmallPhotoRemoved = removed;
  const preview = document.getElementById("menuPhotoSmallPreview");
  const removeButton = document.getElementById("menuPhotoSmallRemove");
  const status = document.getElementById("menuPhotoSmallStatus");
  if (preview) {
    preview.src = dataUrl;
    preview.classList.toggle("hidden", !dataUrl);
  }
  removeButton?.classList.toggle("hidden", !dataUrl);
  if (status) {
    status.textContent = dataUrl
      ? `Foto siap disimpan (${Math.max(1, Math.ceil(menuSmallPhotoSizeBytes / 1024))} KB).`
      : removed
        ? "Foto porsi kecil akan dihapus saat menu disimpan."
        : "JPG, PNG, atau WebP. Foto dikompres otomatis.";
  }
}

window.handleMenuSmallPhotoChange = async function (input) {
  const file = input.files?.[0];
  if (!file) return;
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    input.value = "";
    showToast("Pilih foto porsi kecil dalam format JPG, PNG, atau WebP.", "error");
    return;
  }
  if (file.size > 20 * 1024 * 1024) {
    input.value = "";
    showToast("Ukuran foto asli maksimal 20 MB.", "error");
    return;
  }
  const requestVersion = ++menuSmallPhotoRequestVersion;
  menuSmallPhotoProcessing = true;
  const status = document.getElementById("menuPhotoSmallStatus");
  if (status) {
    status.innerHTML =
      '<i class="fa-solid fa-spinner fa-spin mr-1"></i>Mengompres foto porsi kecil...';
  }
  try {
    const compressed = await compressArrivalPhoto(file, {
      maxDimension: 1000,
      maxBytes: 170 * 1024,
    });
    if (requestVersion !== menuSmallPhotoRequestVersion) return;
    menuSmallPhotoProcessing = false;
    updateMenuSmallPhotoPreview(compressed.dataUrl, compressed.sizeBytes);
  } catch (error) {
    if (requestVersion !== menuSmallPhotoRequestVersion) return;
    menuSmallPhotoProcessing = false;
    input.value = "";
    if (status) status.textContent = error.message || "Foto gagal diproses.";
    showToast(error.message || "Foto gagal diproses.", "error");
  }
};

window.removeMenuSmallPhoto = function () {
  menuSmallPhotoRequestVersion += 1;
  menuSmallPhotoProcessing = false;
  const input = document.getElementById("menuFotoKecil");
  if (input) input.value = "";
  updateMenuSmallPhotoPreview("", 0, true);
};

function updatePurchaseOrderPortionPhotoPreview(portion) {
  const state = purchaseOrderPortionPhotos[portion];
  if (!state) return;
  const suffix = portion === "besar" ? "Besar" : "Kecil";
  const preview = document.getElementById(`purchaseOrderPhoto${suffix}Preview`);
  const removeButton = document.getElementById(`purchaseOrderPhoto${suffix}Remove`);
  const status = document.getElementById(`purchaseOrderPhoto${suffix}Status`);
  if (preview) {
    preview.src = state.dataUrl;
    preview.classList.toggle("hidden", !state.dataUrl);
  }
  removeButton?.classList.toggle("hidden", !state.dataUrl);
  if (status) {
    status.textContent = state.dataUrl
      ? `Foto siap disimpan (${Math.max(1, Math.ceil(state.sizeBytes / 1024))} KB).`
      : state.removed
        ? "Foto akan dihapus saat menu disimpan."
        : "JPG, PNG, atau WebP; foto dikompres agar aman disimpan di Firebase.";
  }
}

function resetPurchaseOrderPortionPhotos(menu = null) {
  for (const portion of ["besar", "kecil"]) {
    const state = purchaseOrderPortionPhotos[portion];
    state.requestVersion += 1;
    state.removed = false;
    state.processing = false;
    const suffix = portion === "besar" ? "Besar" : "Kecil";
    const input = document.getElementById(`purchaseOrderFoto${suffix}`);
    if (input) input.value = "";
    state.dataUrl =
      portion === "besar"
        ? menu?.fotoPorsiBesar || menu?.fotoMenu || ""
        : menu?.fotoPorsiKecil || "";
    state.sizeBytes =
      portion === "besar"
        ? Number(menu?.fotoPorsiBesarSizeBytes || menu?.fotoMenuSizeBytes || 0)
        : Number(menu?.fotoPorsiKecilSizeBytes || 0);
    updatePurchaseOrderPortionPhotoPreview(portion);
  }
}

window.handlePurchaseOrderPortionPhotoChange = async function (input, portion) {
  const state = purchaseOrderPortionPhotos[portion];
  if (!state) return showToast("Jenis foto porsi tidak valid.", "error");
  const file = input.files?.[0];
  if (!file) return;
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    input.value = "";
    showToast("Pilih foto JPG, PNG, atau WebP.", "error");
    return;
  }
  if (file.size > 20 * 1024 * 1024) {
    input.value = "";
    showToast("Ukuran foto asli maksimal 20 MB.", "error");
    return;
  }
  const requestVersion = ++state.requestVersion;
  state.processing = true;
  const suffix = portion === "besar" ? "Besar" : "Kecil";
  const status = document.getElementById(`purchaseOrderPhoto${suffix}Status`);
  if (status) {
    status.innerHTML =
      '<i class="fa-solid fa-spinner fa-spin mr-1"></i>Mengompres foto...';
  }
  try {
    const compressed = await compressArrivalPhoto(file, {
      maxDimension: 1000,
      maxBytes: 170 * 1024,
    });
    if (requestVersion !== state.requestVersion) return;
    state.dataUrl = compressed.dataUrl;
    state.sizeBytes = compressed.sizeBytes;
    state.removed = false;
    state.processing = false;
    updatePurchaseOrderPortionPhotoPreview(portion);
  } catch (error) {
    if (requestVersion !== state.requestVersion) return;
    state.processing = false;
    input.value = "";
    if (status) status.textContent = error.message || "Foto gagal diproses.";
    showToast(error.message || "Foto gagal diproses.", "error");
  }
};

window.removePurchaseOrderPortionPhoto = function (portion) {
  const state = purchaseOrderPortionPhotos[portion];
  if (!state) return;
  state.requestVersion += 1;
  state.dataUrl = "";
  state.sizeBytes = 0;
  state.removed = true;
  state.processing = false;
  const suffix = portion === "besar" ? "Besar" : "Kecil";
  const input = document.getElementById(`purchaseOrderFoto${suffix}`);
  if (input) input.value = "";
  updatePurchaseOrderPortionPhotoPreview(portion);
};

function renderMenuPMSummary() {
  const container = document.getElementById("menuPMSummaryCards");
  const dateInput = document.getElementById("menuPMDate");
  if (!container || !dateInput) return;

  const today = getLocalDateString();
  if (!dateInput.value) dateInput.value = today;
  const date = dateInput.value;
  if (!date) return;

  if (
    !window.appState.pmsLoaded ||
    (date !== today && !window.appState.pmDailyHistoryLoaded)
  ) {
    container.innerHTML = `<div class="rounded-xl border border-slate-200 bg-slate-50 p-5 text-sm text-slate-500 sm:col-span-2 xl:col-span-4" role="status"><i class="fa-solid fa-spinner fa-spin mr-2"></i>Memuat ringkasan PM...</div>`;
    return;
  }

  if (date === today && window.appState.pmsError) {
    container.innerHTML = `<div class="rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700 sm:col-span-2 xl:col-span-4" role="alert">${escapeHtml(window.appState.pmsError)}</div>`;
    return;
  }

  if (date !== today && window.appState.pmDailyHistoryError) {
    container.innerHTML = `<div class="rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700 sm:col-span-2 xl:col-span-4" role="alert">${escapeHtml(window.appState.pmDailyHistoryError)}</div>`;
    return;
  }

  const record =
    date === today
      ? buildDailyPMSnapshot(window.appState.pms, date)
      : (window.appState.pmDailyHistory || []).find(
          (item) => String(item.date || item.id) === date,
        );
  const hasRecord = Boolean(record);
  const sampleCount = hasRecord
    ? Number(
        record.totalSampel ??
          (record.pmDetails || []).reduce(
            (total, item) => total + Number(item.jumlahSampel || 0),
            0,
          ),
      )
    : null;
  const totalPenerimaDenganSampel = hasRecord
    ? Number(record.totalPenerima || 0) + Number(sampleCount || 0)
    : null;
  const bufferCount = hasRecord ? Math.ceil(totalPenerimaDenganSampel * 0.025) : null;
  const b3Details = hasRecord
    ? (Array.isArray(record.pmDetails) ? record.pmDetails : []).filter(
        (item) => item.jenis === "B3",
      )
    : [];
  const pmDetails = hasRecord && Array.isArray(record.pmDetails)
    ? record.pmDetails
    : [];
  const pmDetailsAvailable =
    hasRecord && (pmDetails.length > 0 || Number(record.pmCount || 0) === 0);
  const schoolDetailsAvailable =
    pmDetailsAvailable &&
    pmDetails
      .filter((item) => item.jenis !== "B3")
      .every(
        (item) =>
          item.anakSekolahPorsiBesar != null && item.guruTendik != null,
      );
  const b3DetailsAvailable =
    pmDetailsAvailable &&
    b3Details.every(
      (item) =>
        item.balita != null && item.bumil != null && item.busui != null,
    );
  const sumB3Detail = (key, fallbackKey = key) =>
    b3Details.reduce(
      (total, item) =>
        total + Number(item[key] ?? item[fallbackKey] ?? 0),
      0,
    );
  const sumDetails = (key) =>
    pmDetails.reduce((total, item) => total + Number(item[key] || 0), 0);
  const anakSekolahPorsiKecil = pmDetailsAvailable
    ? pmDetails.reduce(
        (total, item) =>
          total +
        Number(
          item.anakSekolahPorsiKecil ??
            (["SD", "TK"].includes(item.jenis) ? item.porsiKecil || 0 : 0),
        ),
        0,
      )
    : null;
  const b3Breakdown = {
    total: hasRecord
      ? b3Details.reduce((total, item) => total + Number(item.totalPenerima || 0), 0)
      : null,
    balita: hasRecord ? sumB3Detail("balita", "porsiKecil") : null,
    bumil:
      hasRecord && b3Details.every((item) => item.bumil != null)
        ? sumB3Detail("bumil")
        : null,
    busui:
      hasRecord && b3Details.every((item) => item.busui != null)
        ? sumB3Detail("busui")
        : null,
    sample: hasRecord
      ? b3Details.reduce((total, item) => total + Number(item.jumlahSampel || 0), 0)
      : null,
  };
  const portionBreakdowns = {
    besar: {
      total: hasRecord ? Number(record.porsiBesar || 0) : null,
      anakSekolah: schoolDetailsAvailable
        ? sumDetails("anakSekolahPorsiBesar")
        : null,
      guru: schoolDetailsAvailable ? sumDetails("guruTendik") : null,
      bumil: b3DetailsAvailable ? sumB3Detail("bumil") : null,
      busui: b3DetailsAvailable ? sumB3Detail("busui") : null,
      sample: sampleCount,
      balita: 0,
    },
    kecil: {
      total: hasRecord ? Number(record.porsiKecil || 0) : null,
      anakSekolah: anakSekolahPorsiKecil,
      guru: 0,
      bumil: 0,
      busui: 0,
      sample: 0,
      balita: b3DetailsAvailable ? sumB3Detail("balita", "porsiKecil") : null,
    },
  };
  const cards = [
    {
      label: "Total Penerima Manfaat",
      value: totalPenerimaDenganSampel,
      icon: "fa-users",
      color: "sky",
      note: "Sudah termasuk sampel",
    },
    {
      label: "Total Porsi Besar",
      id: "porsiBesar",
      value: hasRecord ? Number(record.porsiBesar || 0) : null,
      icon: "fa-bowl-food",
      color: "emerald",
      note: "Klik untuk rincian penerima",
    },
    {
      label: "Total Porsi Kecil",
      id: "porsiKecil",
      value: hasRecord ? Number(record.porsiKecil || 0) : null,
      icon: "fa-utensils",
      color: "indigo",
      note: "Klik untuk rincian penerima",
    },
    {
      label: "Sampel",
      value: sampleCount,
      icon: "fa-vial",
      color: "violet",
      note: "2 per sekolah; 1 per Posyandu/B3",
    },
    {
      label: "Buffer 2,5%",
      value: bufferCount,
      icon: "fa-boxes-stacked",
      color: "amber",
      note: "Dibulatkan ke atas dari total penerima + sampel",
    },
    {
      label: "Total + Buffer",
      value: hasRecord ? totalPenerimaDenganSampel + bufferCount : null,
      icon: "fa-calculator",
      color: "orange",
      note: "Penerima manfaat termasuk sampel, ditambah buffer",
    },
    {
      id: "b3",
      label: "Total B3",
      value: b3Breakdown.total,
      icon: "fa-people-group",
      color: "emerald",
      note: "Klik untuk rincian Balita, Bumil, Busui, dan sampel",
    },
  ];
  const colorClasses = {
    sky: "border-sky-100 text-sky-700 bg-sky-50",
    emerald: "border-emerald-100 text-emerald-700 bg-emerald-50",
    indigo: "border-indigo-100 text-indigo-700 bg-indigo-50",
    violet: "border-violet-100 text-violet-700 bg-violet-50",
    amber: "border-amber-100 text-amber-700 bg-amber-50",
    orange: "border-orange-100 text-orange-700 bg-orange-50",
  };
  const selectedDateLabel = new Date(`${date}T00:00:00`).toLocaleDateString(
    "id-ID",
    { dateStyle: "long" },
  );
  const status = hasRecord
    ? `Data untuk ${selectedDateLabel}`
    : `Belum ada rekap PM tersimpan untuk ${selectedDateLabel}.`;

  container.innerHTML = `${cards
    .map(
      (card) => ["b3", "porsiBesar", "porsiKecil"].includes(card.id) ? `
        <button
          type="button"
          data-menu-summary-card="${card.id}"
          aria-haspopup="dialog"
          aria-label="Lihat rincian ${escapeHtml(card.label)}"
          class="group w-full rounded-xl border ${colorClasses[card.color]} p-4 text-left transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-2"
        >
          <span class="flex items-center justify-between gap-3">
            <span class="text-[11px] font-bold uppercase tracking-wide text-slate-500">${card.label}</span>
            <span class="flex h-9 w-9 items-center justify-center rounded-lg ${colorClasses[card.color]}"><i class="fa-solid ${card.icon}"></i></span>
          </span>
          <span class="mt-3 block text-2xl font-extrabold text-slate-800">${card.value === null ? "-" : card.value.toLocaleString("id-ID")}</span>
          <span class="mt-1 block text-[10px] text-slate-500">${card.note}</span>
        </button>` : `
        <article class="rounded-xl border ${colorClasses[card.color]} p-4">
          <div class="flex items-center justify-between gap-3">
            <p class="text-[11px] font-bold uppercase tracking-wide text-slate-500">${card.label}</p>
            <span class="flex h-9 w-9 items-center justify-center rounded-lg ${colorClasses[card.color]}"><i class="fa-solid ${card.icon}"></i></span>
          </div>
          <p class="mt-3 text-2xl font-extrabold text-slate-800">${card.value === null ? "-" : card.value.toLocaleString("id-ID")}</p>
          <p class="mt-1 text-[10px] text-slate-500">${card.note}</p>
        </article>`,
    )
    .join("")}
    <p class="text-[11px] ${hasRecord ? "text-slate-400" : "text-amber-700"} sm:col-span-2 xl:col-span-4" role="status">${status}</p>`;
  container
    .querySelector('[data-menu-summary-card="b3"]')
    ?.addEventListener("click", (event) => {
      const message =
        b3Breakdown.total === null
          ? `Belum ada rekap PM untuk ${selectedDateLabel}.`
          : b3Breakdown.bumil === null || b3Breakdown.busui === null
            ? "Rincian Bumil dan Busui belum tersimpan pada rekap tanggal ini."
            : "";
      openMenuPMBreakdownModal(
        "Rincian Penerima B3",
        date,
        "Total penerima B3",
        b3Breakdown.total,
        [
          { label: "Balita", value: b3Breakdown.balita, tone: "text-sky-700" },
          { label: "Bumil", value: b3Breakdown.bumil, tone: "text-rose-700" },
          { label: "Busui", value: b3Breakdown.busui, tone: "text-violet-700" },
          { label: "Sampel", value: b3Breakdown.sample, tone: "text-amber-700" },
        ],
        message,
        event.currentTarget,
      );
    });
  ["besar", "kecil"].forEach((portion) => {
    container
      .querySelector(`[data-menu-summary-card="porsi${portion === "besar" ? "Besar" : "Kecil"}"]`)
      ?.addEventListener("click", (event) => {
        const breakdown = portionBreakdowns[portion];
        const rows = [
          {
            label: "Anak sekolah",
            value: breakdown.anakSekolah,
            tone: "text-sky-700",
          },
          { label: "Guru/Tendik", value: breakdown.guru, tone: "text-indigo-700" },
          { label: "Bumil", value: breakdown.bumil, tone: "text-rose-700" },
          { label: "Busui", value: breakdown.busui, tone: "text-violet-700" },
          { label: "Sampel", value: breakdown.sample, tone: "text-amber-700" },
          { label: "Balita", value: breakdown.balita, tone: "text-emerald-700" },
        ];
        const unavailableDetails = rows.some((row) => row.value === null);
        const message =
          breakdown.total === null
            ? `Belum ada rekap PM untuk ${selectedDateLabel}.`
            : unavailableDetails
              ? "Sebagian rincian belum tersimpan pada rekap tanggal ini."
              : portion === "besar"
                ? "Jumlah porsi besar sudah termasuk sampel."
                : "Jumlah porsi kecil tidak termasuk sampel.";
        openMenuPMBreakdownModal(
          `Rincian Porsi ${portion === "besar" ? "Besar" : "Kecil"}`,
          date,
          "Total porsi",
          breakdown.total,
          rows,
          message,
          event.currentTarget,
        );
      });
  });
}

window.renderMenuPMSummary = renderMenuPMSummary;

function openMenuPMBreakdownModal(
  title,
  date,
  totalLabel,
  total,
  rows,
  message,
  trigger,
) {
  const dateLabel = new Date(`${date}T00:00:00`).toLocaleDateString("id-ID", {
    dateStyle: "long",
  });
  const count = (value) =>
    value === null ? "—" : Number(value).toLocaleString("id-ID");
  const modal = document.createElement("div");
  modal.className =
    "fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm";
  modal.innerHTML = `
    <section class="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-6" role="dialog" aria-modal="true" aria-labelledby="menuPMBreakdownTitle">
      <div class="flex items-start justify-between gap-4">
        <div>
          <h2 id="menuPMBreakdownTitle" class="text-lg font-bold text-slate-900">${escapeHtml(title)}</h2>
          <p class="mt-1 text-xs text-slate-500">${escapeHtml(dateLabel)}</p>
        </div>
        <button type="button" data-close-menu-breakdown class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100" aria-label="Tutup rincian"><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="mt-5 rounded-xl border border-emerald-100 bg-emerald-50 p-4">
        <p class="text-[10px] font-bold uppercase tracking-wide text-emerald-700">${escapeHtml(totalLabel)}</p>
        <p class="mt-1 text-2xl font-extrabold text-slate-900">${count(total)}</p>
      </div>
      <div class="mt-3 grid grid-cols-2 gap-3">
        ${rows
          .map(
            ({ label, value, tone }) => `
              <div class="rounded-xl border border-slate-100 bg-white p-4">
                <p class="text-[11px] font-semibold text-slate-500">${label}</p>
                <p class="mt-1 text-xl font-extrabold ${tone}">${count(value)}</p>
              </div>`,
          )
          .join("")}
      </div>
      ${message ? `<p class="mt-4 text-xs text-amber-700" role="status">${escapeHtml(message)}</p>` : ""}
      <div class="mt-5 flex justify-end">
        <button type="button" data-close-menu-breakdown class="min-h-10 rounded-xl bg-slate-100 px-4 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-200">Tutup</button>
      </div>
    </section>`;

  const close = () => {
    document.removeEventListener("keydown", handleKeydown);
    modal.remove();
    if (trigger instanceof HTMLElement) trigger.focus();
  };
  const handleKeydown = (event) => {
    if (event.key === "Escape") close();
  };
  modal.addEventListener("click", (event) => {
    if (event.target === modal) close();
  });
  modal.querySelectorAll("[data-close-menu-breakdown]").forEach((button) => {
    button.addEventListener("click", close);
  });
  document.addEventListener("keydown", handleKeydown);
  document.body.append(modal);
  modal.querySelector("[data-close-menu-breakdown]")?.focus();
}

function renderMenuTable() {
  const tbody = document.getElementById("menuTableBody");
  const search = document.getElementById("menuSearch");
  if (!tbody) return;

  if (
    !window.appState.menusLoaded ||
    !window.appState.purchaseOrdersLoaded
  ) {
    tbody.innerHTML = `<tr><td colspan="6" class="px-5 py-10 text-center text-sky-700"><i class="fa-solid fa-spinner fa-spin mr-2"></i>Memuat data menu dan PO dari Firebase...</td></tr>`;
    return;
  }
  if (window.appState.purchaseOrdersError) {
    tbody.innerHTML = `<tr><td colspan="6" class="px-5 py-10 text-center text-rose-700">${escapeHtml(window.appState.purchaseOrdersError)}</td></tr>`;
    return;
  }

  const readOnly = window.appState.access?.role === USER_ROLES.ACCOUNTANT;
  const canViewOrganoleptic = isAdminRole() || window.appState.access?.role === USER_ROLES.NUTRITIONIST;
  document.querySelector('button[onclick="openPurchaseOrderModal()"]')?.classList.toggle("hidden", readOnly);
  const query = (search?.value || "").trim().toLocaleLowerCase("id-ID");
  const menus = [...window.appState.menus]
    .filter((menu) => {
      return `${menu.namaMenu || ""} ${JSON.stringify(menu.akgPorsiBesar || {})} ${JSON.stringify(menu.akgPorsiKecil || {})} ${menu.energi || ""} ${menu.protein || ""} ${menu.lemak || ""} ${menu.karbohidrat || ""} ${menu.serat || ""} ${menu.porsiBesar || ""} ${menu.porsiKecil || ""}`
        .toLocaleLowerCase("id-ID")
        .includes(query);
    })
    .sort((a, b) =>
      String(b.tanggal || "").localeCompare(String(a.tanggal || "")),
    );

  if (!menus.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="px-5 py-10 text-center text-slate-400">${query ? "Menu tidak ditemukan" : "Belum ada menu. Tambahkan menu dan PO pertama."}</td></tr>`;
    renderMenuPagination(0);
    return;
  }

  const pageSize = window.appState.menuPageSize || 10;
  const pageCount = Math.max(1, Math.ceil(menus.length / pageSize));
  window.appState.menuPage = Math.min(
    Math.max(1, window.appState.menuPage || 1),
    pageCount,
  );
  const start = (window.appState.menuPage - 1) * pageSize;
  const visibleMenus = menus.slice(start, start + pageSize);
  tbody.innerHTML = visibleMenus
    .map(
      (menu) => {
        const largePhoto = menu.fotoPorsiBesar || menu.fotoMenu || "";
        const smallPhoto = menu.fotoPorsiKecil || "";
        const largeAkg = getMenuAkgForPortion(menu, "besar");
        const smallAkg = getMenuAkgForPortion(menu, "kecil");
        const menuOrders = (window.appState.purchaseOrders || [])
          .filter((order) => String(order.menuId || "") === String(menu.id || ""))
          .sort((a, b) =>
            String(b.date || "").localeCompare(String(a.date || "")),
          );
        const totalPaguSource =
          menu.totalPagu ??
          menuOrders.find(
            (order) => order.pagu !== null && order.pagu !== undefined,
          )?.pagu;
        const totalPagu =
          totalPaguSource === null || totalPaguSource === undefined
            ? Number(menu.porsiBesar || 0) * 10000 +
              Number(menu.porsiKecil || 0) * 8000
            : Number(totalPaguSource);
        const totalBelanja = menuOrders.reduce((sum, order) => {
          if (
            order.totalAmount !== null &&
            order.totalAmount !== undefined &&
            Number.isFinite(Number(order.totalAmount))
          ) {
            return sum + Number(order.totalAmount);
          }
          return (
            sum +
            (Array.isArray(order.items) ? order.items : []).reduce(
              (itemTotal, item) => {
                const subtotal =
                  item.subtotal !== null &&
                  item.subtotal !== undefined &&
                  Number.isFinite(Number(item.subtotal))
                    ? Number(item.subtotal)
                    : Number(item.jumlah || 0) * Number(item.hargaSatuan || 0);
                return itemTotal + subtotal;
              },
              0,
            )
          );
        }, 0);
        const sisaPagu = totalPagu - totalBelanja;
        const akgSummary = (label, akg) =>
          `<div><p class="font-semibold text-slate-700">Porsi ${label}</p><p class="mt-0.5 text-[10px] leading-5 text-slate-600">Energi ${escapeHtml(akg.energi ?? "-")} kkal - Protein ${escapeHtml(akg.protein ?? "-")} g - Lemak ${escapeHtml(akg.lemak ?? "-")} g - Karbo ${escapeHtml(akg.karbohidrat ?? "-")} g - Serat ${escapeHtml(akg.serat ?? "-")} g</p></div>`;
        const photoButton = (photo, portion, icon, title) => `<button type="button" onclick="openMenuDetail('${escapeHtml(menu.id)}','${portion}')" title="Lihat detail ${title}" aria-label="Lihat detail ${title} ${escapeHtml(menu.namaMenu || "menu")}" class="group flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 transition hover:border-sky-400 hover:ring-2 hover:ring-sky-100">${photo ? `<img src="${escapeHtml(photo)}" alt="Foto ${title} ${escapeHtml(menu.namaMenu || "menu")}" loading="lazy" class="h-full w-full object-cover transition group-hover:scale-105"/>` : `<i class="fa-solid ${icon} text-slate-300"></i>`}</button>`;
        return `
    <tr class="hover:bg-slate-50/80 transition-colors">
      <td class="px-3 py-4 whitespace-nowrap font-medium text-slate-600">${escapeHtml(formatDateID(menu.tanggal || ""))}</td>
      <td class="px-5 py-4"><div class="flex min-w-56 items-center gap-3"><div class="flex shrink-0 gap-1">${photoButton(largePhoto, "besar", "fa-bowl-food", "porsi besar")}${photoButton(smallPhoto, "kecil", "fa-bowl-rice", "porsi kecil")}</div><div class="min-w-0"><p class="font-bold text-slate-800">${escapeHtml(menu.namaMenu || "-")}</p><p class="mt-1 text-[10px] text-slate-500">Besar ${Number(menu.porsiBesar || 0).toLocaleString("id-ID")} - kecil ${Number(menu.porsiKecil || 0).toLocaleString("id-ID")}</p><button type="button" onclick="openMenuDetail('${escapeHtml(menu.id)}')" class="mt-1 text-[10px] font-bold text-sky-700 hover:underline">Lihat detail</button></div></div></td>
      <td class="px-3 py-4"><div class="min-w-72 space-y-2">${akgSummary("Besar", largeAkg)}<div class="border-t border-slate-100 pt-2">${akgSummary("Kecil", smallAkg)}</div></div></td>
      <td class="px-3 py-4"><div class="min-w-44 space-y-2"><div><p class="font-semibold text-slate-700">Total Pagu</p><p class="mt-0.5 text-[10px] leading-5 text-slate-600">${formatRupiah(totalPagu)}</p></div><div class="border-t border-slate-100 pt-2"><p class="font-semibold text-slate-700">Total Belanja</p><p class="mt-0.5 text-[10px] leading-5 text-slate-600">${formatRupiah(totalBelanja)}</p></div></div></td>
      <td class="px-5 py-4 text-right whitespace-nowrap"><span class="inline-flex rounded-lg px-2.5 py-1.5 font-bold ${sisaPagu < 0 ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"}">${formatRupiahSigned(sisaPagu)}</span></td>
      <td class="px-2 py-4 text-right whitespace-nowrap">
        <button type="button" onclick="shareMenuPurchaseOrderWhatsApp('${escapeHtml(menu.id)}')" class="rounded-lg p-2 text-green-600 hover:bg-green-50" title="Bagikan PO ke WhatsApp" aria-label="Bagikan PO ${escapeHtml(menu.namaMenu || "")} ke WhatsApp"><i class="fa-brands fa-whatsapp"></i></button>
        <button type="button" onclick="openMenuSharePreview('${escapeHtml(menu.id)}')" class="rounded-lg p-2 text-violet-600 hover:bg-violet-50" title="Pratinjau dan bagikan menu" aria-label="Pratinjau dan bagikan menu ${escapeHtml(menu.namaMenu || "")}"><i class="fa-solid fa-share-nodes"></i></button>
        ${canViewOrganoleptic ? `<button type="button" onclick="viewMenuOrganoleptic(decodeURIComponent('${encodeURIComponent(String(menu.tanggal || ""))}'), decodeURIComponent('${encodeURIComponent(String(menu.namaMenu || "Menu"))}'), this)" class="rounded-lg p-2 text-emerald-700 hover:bg-emerald-50" title="Lihat uji organoleptik seluruh sekolah" aria-label="Lihat uji organoleptik ${escapeHtml(menu.namaMenu || "")}"><i class="fa-solid fa-clipboard-list"></i></button>` : ""}
        ${readOnly ? "" : `
        <button type="button" onclick="editMenu('${escapeHtml(menu.id)}')" class="p-2 text-sky-600 hover:bg-sky-50 rounded-lg" title="Edit menu"><i class="fa-solid fa-pen-to-square"></i></button>
        <button type="button" onclick="deleteMenu('${escapeHtml(menu.id)}')" class="p-2 text-red-600 hover:bg-red-50 rounded-lg" title="Hapus menu"><i class="fa-solid fa-trash-can"></i></button>`}
      </td>
    </tr>`;
      },
    )
    .join("");
  renderMenuPagination(menus.length);
}

window.viewMenuOrganoleptic = async function (date, menuName, button) {
  const role = window.appState.access?.role;
  if (!isAdminRole(role) && role !== USER_ROLES.NUTRITIONIST) {
    return showToast("Akses rekap uji organoleptik hanya untuk Ahli Gizi dan Admin", "error");
  }
  const modal = document.getElementById("menuOrganolepticModal");
  const body = document.getElementById("menuOrganolepticBody");
  if (!modal || !body || !date) return;
  document.getElementById("menuOrganolepticTitle").textContent = `Uji organoleptik · ${menuName}`;
  document.getElementById("menuOrganolepticDate").textContent = formatDateID(date);
  modal.classList.remove("hidden");
  modal.classList.add("flex");
  body.innerHTML = '<p class="py-8 text-center text-sm text-slate-500"><i class="fa-solid fa-spinner fa-spin mr-2"></i>Memuat hasil dari seluruh sekolah...</p>';
  if (button) button.disabled = true;
  try {
    const snapshot = await getDocs(query(collection(db, "school_meal_receipts"), where("date", "==", date)));
    const reports = snapshot.docs.map((item) => item.data()).sort((a, b) => String(a.schoolName || "").localeCompare(String(b.schoolName || ""), "id"));
    body.innerHTML = reports.length ? reports.map((report) => {
      const sensory = report.sensory || {};
      const sensoryChecks = ["aroma", "rasa", "tampilan"].map((key) => {
        const status = sensory[key];
        const isUnfit = status === "tidak_layak";
        return `<div class="flex items-center justify-between rounded-lg ${isUnfit ? "bg-rose-50 text-rose-800" : "bg-emerald-50 text-emerald-800"} px-3 py-2 text-xs"><span class="font-semibold capitalize">${key}</span><span class="font-bold">${status === "layak" ? "Layak" : isUnfit ? "Tidak layak" : "Belum dinilai"}</span></div>`;
      }).join("");
      const unfitComponents = Object.entries(report.organoleptic || {}).filter(([, item]) => item.status === "tidak_layak").map(([key, item]) =>
        `<article class="rounded-lg border border-rose-100 bg-rose-50/60 p-3"><p class="text-xs font-bold text-rose-800"><i class="fa-solid fa-triangle-exclamation mr-1"></i>${escapeHtml(item.label || key)}</p><p class="mt-1 text-xs leading-5 text-slate-700">${escapeHtml(item.note || "Catatan tidak diisi")}</p></article>`
      ).join("");
      const consumable = report.consumptionStatus === "layak";
      return `<article class="rounded-2xl border border-slate-200 bg-white p-4"><div class="flex flex-wrap items-start justify-between gap-3"><div><h3 class="text-sm font-extrabold text-slate-900">${escapeHtml(report.schoolName || "Sekolah")}</h3><p class="mt-1 text-[11px] text-slate-500">Waktu pengiriman: ${escapeHtml(report.deliveryTimingLabel || report.deliveryTiming || "Belum diisi")}</p><p class="mt-1 text-[10px] text-slate-400">Menu: ${escapeHtml(report.menuName || menuName)}</p></div><span class="rounded-full ${consumable ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"} px-2.5 py-1 text-[10px] font-bold">${consumable ? "Layak dikonsumsi" : "Tidak layak dikonsumsi"}</span></div><div class="mt-3 grid gap-2 sm:grid-cols-3">${sensoryChecks}</div><div class="mt-3"><h4 class="mb-2 text-[10px] font-bold uppercase tracking-wide text-slate-500">Makanan tidak layak dan catatan</h4><div class="space-y-2">${unfitComponents || '<p class="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">Tidak ada makanan yang ditandai tidak layak.</p>'}</div></div></article>`;
    }).join("") : '<div class="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center"><i class="fa-regular fa-clipboard text-2xl text-slate-300"></i><p class="mt-2 text-sm font-bold text-slate-700">Belum ada hasil uji</p><p class="mt-1 text-xs text-slate-500">Belum ada sekolah yang mengirim konfirmasi untuk tanggal menu ini.</p></div>';
  } catch (error) {
    console.error("Gagal memuat hasil uji organoleptik:", error);
    body.innerHTML = '<p class="rounded-xl bg-rose-50 p-4 text-xs font-semibold text-rose-700">Hasil tidak dapat dimuat. Periksa koneksi dan aturan Firestore.</p>';
  } finally {
    if (button) button.disabled = false;
  }
};

window.closeMenuOrganoleptic = function () {
  const modal = document.getElementById("menuOrganolepticModal");
  modal?.classList.add("hidden");
  modal?.classList.remove("flex");
};

function renderMenuPagination(total) {
  const container = document.getElementById("menuPagination");
  if (!container) return;
  const pageSize = window.appState.menuPageSize || 10;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(window.appState.menuPage || 1, pages);
  const first = total ? (page - 1) * pageSize + 1 : 0;
  const last = Math.min(page * pageSize, total);
  container.innerHTML = `
    <div class="text-xs text-slate-500">Menampilkan <b>${first}-${last}</b> dari <b>${total}</b> menu</div>
    <div class="flex items-center gap-2">
      <label class="flex items-center gap-2 text-xs text-slate-500">Baris
        <select onchange="changeMenuPageSize(this.value)" class="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700">
          ${[10, 25, 50].map((size) => `<option value="${size}" ${pageSize === size ? "selected" : ""}>${size}</option>`).join("")}
        </select>
      </label>
      <button type="button" onclick="changeMenuPage(-1)" ${page <= 1 ? "disabled" : ""} class="h-8 w-8 rounded-lg border border-slate-200 text-slate-600 disabled:opacity-40"><i class="fa-solid fa-chevron-left"></i></button>
      <span class="min-w-20 text-center text-xs text-slate-600">${page} / ${pages}</span>
      <button type="button" onclick="changeMenuPage(1)" ${page >= pages ? "disabled" : ""} class="h-8 w-8 rounded-lg border border-slate-200 text-slate-600 disabled:opacity-40"><i class="fa-solid fa-chevron-right"></i></button>
    </div>`;
}

window.changeMenuPage = function (direction) {
  window.appState.menuPage = Math.max(
    1,
    (window.appState.menuPage || 1) + Number(direction),
  );
  renderMenuTable();
};

window.changeMenuPageSize = function (size) {
  window.appState.menuPageSize = Number(size) || 10;
  window.appState.menuPage = 1;
  renderMenuTable();
};

function renderMenuPurchaseOrderDetails(menu) {
  const section = document.getElementById("menuPurchaseOrderDetails");
  const content = document.getElementById("menuPurchaseOrderDetailsBody");
  if (!section || !content) return;
  section.classList.remove("hidden");

  if (!window.appState.purchaseOrdersLoaded) {
    content.innerHTML =
      '<p class="text-xs text-slate-500"><i class="fa-solid fa-spinner fa-spin mr-1"></i>Memuat barang PO...</p>';
    return;
  }
  if (window.appState.purchaseOrdersError) {
    content.innerHTML = `<p class="text-xs text-rose-700">${escapeHtml(window.appState.purchaseOrdersError)}</p>`;
    return;
  }

  const orders = (window.appState.purchaseOrders || [])
    .filter((order) => String(order.menuId || "") === String(menu.id || ""))
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  if (!orders.length) {
    content.innerHTML =
      '<p class="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">Belum ada barang PO yang tersimpan untuk menu ini.</p>';
    return;
  }

  content.innerHTML = orders
    .map((order) => {
      const items = Array.isArray(order.items) ? order.items : [];
      const rows = items.length
        ? items
            .map(
              (item, index) => `
                <tr class="border-t border-slate-100">
                  <td class="px-3 py-2 text-slate-500">${index + 1}</td>
                  <td class="px-3 py-2 font-medium text-slate-700">${escapeHtml(item.nama || "Barang")}</td>
                  <td class="px-3 py-2">${escapeHtml(item.supplier?.nama || order.supplier?.nama || "-")}</td>
                  <td class="px-3 py-2 text-right whitespace-nowrap">${Number(item.jumlah || 0).toLocaleString("id-ID")} ${escapeHtml(item.satuan || "")}</td>
                  <td class="px-3 py-2 text-right whitespace-nowrap">${formatRupiah(item.hargaSatuan)}</td>
                  <td class="px-3 py-2 text-right whitespace-nowrap font-semibold">${formatRupiah(item.subtotal)}</td>
                </tr>`,
            )
            .join("")
        : '<tr><td colspan="6" class="px-3 py-4 text-center text-slate-400">PO ini belum memiliki rincian barang.</td></tr>';
      const pagu =
        order.pagu === null || order.pagu === undefined
          ? "-"
          : formatRupiah(order.pagu);
      const remaining =
        order.sisaPagu === null || order.sisaPagu === undefined
          ? "-"
          : formatRupiahSigned(order.sisaPagu);
      return `
        <article class="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div class="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-3 py-2 text-[10px]">
            <p class="font-bold text-slate-700">${escapeHtml(order.number || "Purchase Order")} - ${escapeHtml(formatDateID(order.date || ""))}</p>
            <p class="text-slate-600">Pagu ${pagu} - Belanja ${formatRupiah(order.totalAmount)} - Sisa ${remaining}</p>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full min-w-[700px] text-left text-[10px]">
              <thead class="bg-white text-slate-500"><tr><th class="px-3 py-2">No.</th><th class="px-3 py-2">Barang</th><th class="px-3 py-2">Supplier</th><th class="px-3 py-2 text-right">Jumlah</th><th class="px-3 py-2 text-right">Harga Satuan</th><th class="px-3 py-2 text-right">Subtotal</th></tr></thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
        </article>`;
    })
    .join("");
}

window.openMenuModal = function (menuId = "") {
  if (window.appState.access?.role === USER_ROLES.ACCOUNTANT) return showToast("Role Akuntan hanya dapat melihat Menu & PO", "error");
  if (!menuId) return window.openPurchaseOrderModal();
  const form = document.getElementById("formMenu");
  if (!form) return;
  form.reset();
  menuPhotoRequestVersion += 1;
  menuPhotoProcessing = false;
  document.getElementById("menuFoto").value = "";
  updateMenuPhotoPreview();
  menuSmallPhotoRequestVersion += 1;
  menuSmallPhotoProcessing = false;
  document.getElementById("menuFotoKecil").value = "";
  updateMenuSmallPhotoPreview();
  document.getElementById("menuId").value = "";
  document.getElementById("menuTanggal").value = getLocalDateString();
  document.getElementById("menuModalTitle").textContent = "Tambah Menu";
  document.getElementById("menuPurchaseOrderDetails")?.classList.add("hidden");
  if (menuId) {
    const menu = window.appState.menus.find((item) => item.id === menuId);
    if (!menu) return;
    document.getElementById("menuId").value = menu.id;
    document.getElementById("menuTanggal").value =
      menu.tanggal || getLocalDateString();
    document.getElementById("menuNama").value = menu.namaMenu || "";
    renderMenuPurchaseOrderDetails(menu);
    updateMenuPhotoPreview(
      menu.fotoPorsiBesar || menu.fotoMenu || "",
      menu.fotoPorsiBesarSizeBytes || menu.fotoMenuSizeBytes || 0,
    );
    updateMenuSmallPhotoPreview(
      menu.fotoPorsiKecil || "",
      menu.fotoPorsiKecilSizeBytes || 0,
    );
    for (const field of [
      "energi",
      "protein",
      "lemak",
      "karbohidrat",
      "serat",
    ]) {
      const input = document.getElementById(
        `menu${field[0].toUpperCase()}${field.slice(1)}`,
      );
      if (input) input.value = menu[field] || "";
    }
    const smallAkg = getMenuAkgForPortion(menu, "kecil");
    for (const field of [
      "energi",
      "protein",
      "lemak",
      "karbohidrat",
      "serat",
    ]) {
      const input = document.getElementById(
        `menuAkgKecil${field[0].toUpperCase()}${field.slice(1)}`,
      );
      if (input) input.value = smallAkg[field] ?? "";
    }
    setManualAkgPercentageInputs(
      "menuAkg",
      "besar",
      getMenuAkgForPortion(menu, "besar").persentase,
    );
    setManualAkgPercentageInputs(
      "menuAkg",
      "kecil",
      smallAkg.persentase,
    );
    document.getElementById("menuModalTitle").textContent = "Edit Menu";
  }
  window.updateMenuPMCounts();
  document.getElementById("modalMenu").classList.remove("hidden");
};

window.closeMenuModal = function () {
  document.getElementById("modalMenu")?.classList.add("hidden");
  menuPhotoRequestVersion += 1;
  menuPhotoProcessing = false;
  const photoInput = document.getElementById("menuFoto");
  if (photoInput) photoInput.value = "";
  updateMenuPhotoPreview();
  menuSmallPhotoRequestVersion += 1;
  menuSmallPhotoProcessing = false;
  const smallPhotoInput = document.getElementById("menuFotoKecil");
  if (smallPhotoInput) smallPhotoInput.value = "";
  updateMenuSmallPhotoPreview();
};

window.editMenu = function (menuId) {
  window.openPurchaseOrderModal(menuId);
};

window.saveMenu = async function (event) {
  event.preventDefault();
  if (window.appState.access?.role === USER_ROLES.ACCOUNTANT) return showToast("Role Akuntan hanya dapat melihat Menu & PO", "error");
  const button = document.getElementById("saveMenuBtn");
  const id = document.getElementById("menuId").value || `menu_${Date.now()}`;
  const previous = window.appState.menus.find((menu) => menu.id === id);
  const menuPM = getMenuPMSnapshot(document.getElementById("menuTanggal").value);
  if (!menuPM.record) {
    return showToast(
      menuPM.message || "Data PM tidak tersedia untuk tanggal menu ini.",
      menuPM.loading ? "info" : "error",
    );
  }
  if (menuPhotoProcessing || menuSmallPhotoProcessing) {
    return showToast("Tunggu sampai kedua foto selesai diproses.", "info");
  }
  const numericAkgFields = [
    "menuEnergi",
    "menuProtein",
    "menuLemak",
    "menuKarbohidrat",
    "menuSerat",
    "menuAkgKecilEnergi",
    "menuAkgKecilProtein",
    "menuAkgKecilLemak",
    "menuAkgKecilKarbohidrat",
    "menuAkgKecilSerat",
  ];
  const largeAkgPercentages = readManualAkgPercentages("menuAkg", "besar");
  const smallAkgPercentages = readManualAkgPercentages("menuAkg", "kecil");
  if (!largeAkgPercentages || !smallAkgPercentages) {
    return showToast("Persentase gizi harus berupa angka nol atau lebih.", "error");
  }
  const menu = {
    tanggal: document.getElementById("menuTanggal").value,
    namaMenu: document.getElementById("menuNama").value.trim(),
    totalPenerima: Number(menuPM.record.totalPenerima || 0),
    totalSampel: Number(menuPM.record.totalSampel || 0),
    porsiBesar: Number(menuPM.record.porsiBesar || 0),
    porsiKecil: Number(menuPM.record.porsiKecil || 0),
    fotoMenu: "",
    fotoMenuSizeBytes: 0,
    energi: Number(document.getElementById("menuEnergi").value),
    protein: Number(document.getElementById("menuProtein").value),
    lemak: Number(document.getElementById("menuLemak").value),
    karbohidrat: Number(document.getElementById("menuKarbohidrat").value),
    serat: Number(document.getElementById("menuSerat").value),
    akgPorsiBesar: {
      energi: Number(document.getElementById("menuEnergi").value),
      protein: Number(document.getElementById("menuProtein").value),
      lemak: Number(document.getElementById("menuLemak").value),
      karbohidrat: Number(document.getElementById("menuKarbohidrat").value),
      serat: Number(document.getElementById("menuSerat").value),
      persentase: largeAkgPercentages,
    },
    akgPorsiKecil: {
      energi: Number(document.getElementById("menuAkgKecilEnergi").value),
      protein: Number(document.getElementById("menuAkgKecilProtein").value),
      lemak: Number(document.getElementById("menuAkgKecilLemak").value),
      karbohidrat: Number(document.getElementById("menuAkgKecilKarbohidrat").value),
      serat: Number(document.getElementById("menuAkgKecilSerat").value),
      persentase: smallAkgPercentages,
    },
    fotoPorsiBesar: menuPhotoRemoved
      ? ""
      : menuPhotoDataUrl ||
        previous?.fotoPorsiBesar ||
        previous?.fotoMenu ||
        "",
    fotoPorsiBesarSizeBytes: menuPhotoRemoved
      ? 0
      : menuPhotoSizeBytes ||
        previous?.fotoPorsiBesarSizeBytes ||
        previous?.fotoMenuSizeBytes ||
        0,
    fotoPorsiBesarDriveFileId: menuPhotoRemoved ? "" : previous?.fotoPorsiBesarDriveFileId || "",
    fotoPorsiBesarDriveUrl: menuPhotoRemoved ? "" : previous?.fotoPorsiBesarDriveUrl || "",
    fotoPorsiBesarDriveFolderId: menuPhotoRemoved ? "" : previous?.fotoPorsiBesarDriveFolderId || "",
    fotoPorsiBesarDriveMimeType: menuPhotoRemoved ? "" : previous?.fotoPorsiBesarDriveMimeType || "",
    fotoPorsiKecil: menuSmallPhotoRemoved
      ? ""
      : menuSmallPhotoDataUrl || previous?.fotoPorsiKecil || "",
    fotoPorsiKecilSizeBytes: menuSmallPhotoRemoved
      ? 0
      : menuSmallPhotoSizeBytes || previous?.fotoPorsiKecilSizeBytes || 0,
    fotoPorsiKecilDriveFileId: menuSmallPhotoRemoved ? "" : previous?.fotoPorsiKecilDriveFileId || "",
    fotoPorsiKecilDriveUrl: menuSmallPhotoRemoved ? "" : previous?.fotoPorsiKecilDriveUrl || "",
    fotoPorsiKecilDriveFolderId: menuSmallPhotoRemoved ? "" : previous?.fotoPorsiKecilDriveFolderId || "",
    fotoPorsiKecilDriveMimeType: menuSmallPhotoRemoved ? "" : previous?.fotoPorsiKecilDriveMimeType || "",
    updatedAt: new Date().toISOString(),
    ...(previous
      ? {}
      : {
          createdAt: new Date().toISOString(),
          createdBy: window.appState.user?.uid || "",
        }),
  };
  if (
    !menu.tanggal ||
    !menu.namaMenu ||
    !Number.isInteger(menu.porsiBesar) ||
    menu.porsiBesar < 0 ||
    !Number.isInteger(menu.porsiKecil) ||
    menu.porsiKecil < 0 ||
    numericAkgFields.some(
      (fieldId) => document.getElementById(fieldId).value.trim() === "",
    ) ||
    numericAkgFields.some(
      (fieldId) =>
        !Number.isFinite(Number(document.getElementById(fieldId).value)),
    )
  ) {
    showToast(
      "Tanggal, menu, jumlah porsi besar/kecil, dan semua komponen AKG wajib diisi dengan benar.",
      "error",
    );
    return;
  }
  setButtonLoading(button, true, "Menyimpan...");
  try {
    const menuPhotosToUpload = [
      { key: "fotoPorsiBesar", fileKey: "fotoPorsiBesarDriveFileId", portion: "Besar" },
      { key: "fotoPorsiKecil", fileKey: "fotoPorsiKecilDriveFileId", portion: "Kecil" },
    ].filter(({ key }) => menu[key]?.startsWith("data:image/"));
    if (menuPhotosToUpload.length) {
      showToast("Mengunggah foto porsi ke Google Drive...", "info");
      const accessToken = await authorizeGoogleDrive();
      await verifySppDriveFolder(accessToken, MENU_PORTION_DRIVE_FOLDER_ID);
      for (const { key, fileKey, portion } of menuPhotosToUpload) {
        const sizeKey = `${key}SizeBytes`;
        const uploaded = await saveMenuPortionPhotoToDrive(
          menu[key], previous?.[fileKey], accessToken, menu.namaMenu, menu.tanggal, portion,
        );
        if (!uploaded) continue;
        menu[key] = uploaded.imageUrl;
        menu[sizeKey] = uploaded.size;
        menu[fileKey] = uploaded.driveFileId;
        menu[`${key}DriveUrl`] = uploaded.driveUrl;
        menu[`${key}DriveFolderId`] = uploaded.driveFolderId;
        menu[`${key}DriveMimeType`] = uploaded.mimeType;
      }
    }
    await setDoc(doc(db, "menus", id), menu, { merge: true });
    showToast("Menu berhasil disimpan", "success");
    window.closeMenuModal();
  } catch (error) {
    console.error("Gagal menyimpan menu:", error);
    showToast(error.message || "Menu gagal disimpan ke Firebase", "error");
  } finally {
    setButtonLoading(button, false);
  }
};

function getWhatsAppPhone(value) {
  let phone = String(value || "").replace(/\D/g, "");
  if (phone.startsWith("0")) phone = `62${phone.slice(1)}`;
  else if (phone.startsWith("8")) phone = `62${phone}`;
  return phone;
}

function getWhatsAppUrl(message, phone = "") {
  const number = getWhatsAppPhone(phone);
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}

function openWhatsAppMessage(message, phone = "") {
  const whatsappWindow = window.open(getWhatsAppUrl(message, phone), "_blank");
  if (!whatsappWindow)
    showToast(
      "WhatsApp tidak terbuka. Izinkan pop-up browser, lalu coba lagi.",
      "error",
    );
}

function buildMenuAKGWhatsAppMessage(menu) {
  const kitchenName = window.appState.kitchenSettings?.kitchenName || "SPPG";
  const akgPorsiBesar = getMenuAkgForPortion(menu, "besar");
  const akgPorsiKecil = getMenuAkgForPortion(menu, "kecil");
  const formatAkg = (label, akg) => [
    `*AKG Porsi ${label}*`,
    `Energi: ${akg.energi ?? "-"} kkal`,
    `Protein: ${akg.protein ?? "-"} g`,
    `Lemak: ${akg.lemak ?? "-"} g`,
    `Karbohidrat: ${akg.karbohidrat ?? "-"} g`,
    `Serat: ${akg.serat ?? "-"} g`,
  ];
  return [
    `*MENU & PO — ${kitchenName}*`,
    `Tanggal: ${formatDateID(menu.tanggal || "")}`,
    `Menu: ${menu.namaMenu || "-"}`,
    `Porsi besar: ${Number(menu.porsiBesar || 0).toLocaleString("id-ID")}`,
    `Porsi kecil: ${Number(menu.porsiKecil || 0).toLocaleString("id-ID")}`,
    "",
    ...formatAkg("Besar", akgPorsiBesar),
    "",
    ...formatAkg("Kecil", akgPorsiKecil),
  ].join("\n");
}

function getMenuShareData(menuId) {
  const menu = (window.appState.menus || []).find((item) => String(item.id) === String(menuId));
  if (!menu) return null;
  const orders = (window.appState.purchaseOrders || [])
    .filter((order) => String(order.menuId || "") === String(menu.id))
    .sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));
  const items = orders.flatMap((order) => (Array.isArray(order.items) ? order.items : []).map((item) => ({ ...item, poNumber: order.number || "-", poDate: order.date || "" })));
  const totalBelanja = orders.reduce((sum, order) => sum + (Number(order.totalAmount) || (Array.isArray(order.items) ? order.items.reduce((sub, item) => sub + (Number(item.subtotal) || Number(item.jumlah || 0) * Number(item.hargaSatuan || 0)), 0) : 0)), 0);
  const totalPagu = Number(menu.totalPagu ?? orders.find((order) => order.pagu !== undefined && order.pagu !== null)?.pagu ?? (Number(menu.porsiBesar || 0) * 10000 + Number(menu.porsiKecil || 0) * 8000));
  return { menu, orders, items, totalBelanja, totalPagu, akgBesar: getMenuAkgForPortion(menu, "besar"), akgKecil: getMenuAkgForPortion(menu, "kecil") };
}

function buildMenuShareText(menuId) {
  const data = getMenuShareData(menuId);
  if (!data) return "";
  const { menu, orders, items, totalBelanja, totalPagu, akgBesar, akgKecil } = data;
  const akgLines = (label, akg) => [`*AKG porsi ${label}*`, `Energi ${akg.energi ?? "-"} kkal · Protein ${akg.protein ?? "-"} g · Lemak ${akg.lemak ?? "-"} g · Karbohidrat ${akg.karbohidrat ?? "-"} g · Serat ${akg.serat ?? "-"} g`];
  const kitchenName = getSppHeaderSettings().kitchenName || "SPPG";
  return [`*MENU HARIAN — ${kitchenName}*`, `Tanggal: ${formatDateID(menu.tanggal || "")}`, `Menu: ${menu.namaMenu || "-"}`, `Porsi besar: ${Number(menu.porsiBesar || 0).toLocaleString("id-ID")}`, `Porsi kecil: ${Number(menu.porsiKecil || 0).toLocaleString("id-ID")}`, "", ...akgLines("besar", akgBesar), "", ...akgLines("kecil", akgKecil)].join("\n");
}

function openMenuDataModal(menuId, { sharePreview = false, focusPortion = "" } = {}) {
  const data = getMenuShareData(menuId);
  if (!data) return showToast("Data menu tidak ditemukan.", "error");
  const { menu, akgBesar, akgKecil } = data;
  let modal = document.getElementById("menuDataDetailModal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "menuDataDetailModal";
    modal.className = "fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/55 p-3 backdrop-blur-sm sm:p-5";
    modal.onclick = (event) => { if (event.target === modal) modal.remove(); };
    document.body.appendChild(modal);
  }
  const photos = [
    { label: "Porsi besar", url: menu.fotoPorsiBesar || menu.fotoMenu || "", key: "besar" },
    { label: "Porsi kecil", url: menu.fotoPorsiKecil || "", key: "kecil" },
  ].filter((photo) => photo.url);
  const photoMarkup = photos.length ? `<div class="grid grid-cols-1 gap-3 ${photos.length > 1 ? "sm:grid-cols-2" : ""}">${photos.map((photo) => `<figure class="overflow-hidden rounded-2xl border ${focusPortion === photo.key ? "border-sky-400 ring-2 ring-sky-100" : "border-slate-200"} bg-slate-50"><img src="${escapeHtml(photo.url)}" alt="${escapeHtml(photo.label)} ${escapeHtml(menu.namaMenu || "menu")}" class="max-h-[42vh] w-full object-contain"><figcaption class="px-3 py-2 text-xs font-semibold text-slate-600">${photo.label}</figcaption></figure>`).join("")}</div>` : '<div class="rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-500">Foto menu belum tersedia.</div>';
  const akgCard = (label, akg) => `<article class="rounded-xl bg-slate-50 p-3"><p class="text-xs font-bold text-slate-800">AKG porsi ${label}</p><p class="mt-1 text-[11px] leading-5 text-slate-600">Energi ${escapeHtml(akg.energi ?? "-")} kkal · Protein ${escapeHtml(akg.protein ?? "-")} g · Lemak ${escapeHtml(akg.lemak ?? "-")} g · Karbohidrat ${escapeHtml(akg.karbohidrat ?? "-")} g · Serat ${escapeHtml(akg.serat ?? "-")} g</p></article>`;
  const text = buildMenuShareText(menuId);
  modal.innerHTML = `<section class="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="menuDataModalTitle"><header class="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4"><div><p class="text-[10px] font-bold uppercase tracking-wider text-sky-700">Detail menu</p><h2 id="menuDataModalTitle" class="mt-1 text-lg font-bold text-slate-900">${escapeHtml(menu.namaMenu || "Menu")}</h2><p class="mt-1 text-xs text-slate-500">${escapeHtml(formatDateID(menu.tanggal || ""))}</p></div><button type="button" onclick="document.getElementById('menuDataDetailModal')?.remove()" class="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200" aria-label="Tutup"><i class="fa-solid fa-xmark"></i></button></header><div class="min-h-0 space-y-4 overflow-y-auto p-4 sm:p-5">${photoMarkup}<div class="grid grid-cols-2 gap-3"><article class="rounded-xl bg-sky-50 p-3"><p class="text-[10px] font-bold uppercase text-sky-700">Porsi besar</p><strong class="mt-1 block text-lg text-slate-900">${Number(menu.porsiBesar || 0).toLocaleString("id-ID")}</strong></article><article class="rounded-xl bg-indigo-50 p-3"><p class="text-[10px] font-bold uppercase text-indigo-700">Porsi kecil</p><strong class="mt-1 block text-lg text-slate-900">${Number(menu.porsiKecil || 0).toLocaleString("id-ID")}</strong></article></div><div class="grid grid-cols-1 gap-2 sm:grid-cols-2">${akgCard("besar", akgBesar)}${akgCard("kecil", akgKecil)}</div></div><footer class="flex flex-wrap justify-end gap-2 border-t border-slate-100 bg-white px-4 py-3"><button type="button" onclick="document.getElementById('menuDataDetailModal')?.remove()" class="rounded-xl bg-slate-100 px-4 py-2.5 text-xs font-bold text-slate-700">Tutup</button><button type="button" onclick="openMenuSharePreview('${escapeHtml(menu.id)}')" class="rounded-xl bg-violet-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-violet-800"><i class="fa-solid fa-image mr-1"></i>Buat poster PNG</button></footer></section>`;
  modal.dataset.shareText = text;
}

window.openMenuDetail = function (menuId, portion = "") { openMenuDataModal(menuId, { focusPortion: portion }); };
async function loadMenuPosterImage(source, driveFileId = "") {
  if (!source && !driveFileId) return null;
  let blob;
  const parsedDriveId = driveFileId || String(source || "").match(/drive\.google\.com\/(?:file\/d\/|thumbnail\?id=|uc\?.*?id=)([a-zA-Z0-9_-]+)/)?.[1] || "";
  if (parsedDriveId) {
    const accessToken = await authorizeGoogleDrive();
    const response = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(parsedDriveId)}?alt=media`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (response.status === 401) clearDriveToken();
    if (!response.ok) throw new Error("Foto porsi dari Google Drive gagal dimuat untuk poster.");
    blob = await response.blob();
  } else if (String(source).startsWith("data:image/")) {
    const response = await fetch(source);
    blob = await response.blob();
  } else {
    return null;
  }
  return createImageBitmap(blob);
}

function wrapPosterText(context, value, maxWidth, maxLines = 3) {
  return wrapCanvasText(context, value, maxWidth);
}

async function buildMenuPosterImage(menu) {
  const width = 1080;
  const height = 1350;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Browser tidak dapat membuat poster menu.");
  const settings = getSppHeaderSettings();
  const loadTemplate = () => new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Template assets/poster/template.png gagal dimuat."));
    image.src = "./assets/poster/template.png";
  });
  const photoCacheKey = `${menu.id || menu.tanggal || "menu"}|${menu.fotoPorsiBesarDriveFileId || menu.fotoPorsiBesar || menu.fotoMenu || ""}|${menu.fotoPorsiKecilDriveFileId || menu.fotoPorsiKecil || ""}`;
  if (menuPosterPhotoCache.key !== photoCacheKey) menuPosterPhotoCache = { key: photoCacheKey, besar: null, kecil: null };
  const [template, largePhoto, smallPhoto] = await Promise.all([
    loadTemplate(),
    menuPosterPhotoCache.besar || loadMenuPosterImage(menu.fotoPorsiBesar || menu.fotoMenu || "", menu.fotoPorsiBesarDriveFileId || "").then((image) => (menuPosterPhotoCache.besar = image)),
    menuPosterPhotoCache.kecil || loadMenuPosterImage(menu.fotoPorsiKecil || "", menu.fotoPorsiKecilDriveFileId || "").then((image) => (menuPosterPhotoCache.kecil = image)),
  ]);
  context.drawImage(template, 0, 0, width, height);
  const drawPhoto = (image, x, y, w, h, adjustment = { zoom: 1, x: 0, y: 0 }) => {
    if (!image) {
      context.fillStyle = "#d8edf5";
      context.fillRect(x, y, w, h);
      context.fillStyle = "#102d5b";
      context.font = "bold 22px Arial, sans-serif";
      context.textAlign = "center";
      context.fillText("Foto porsi belum tersedia", x + w / 2, y + h / 2);
      return;
    }
    const zoom = Math.min(2.5, Math.max(0.65, Number(adjustment.zoom) || 1));
    const scale = Math.max(w / image.width, h / image.height) * zoom;
    const dw = image.width * scale;
    const dh = image.height * scale;
    const dx = (w - dw) / 2 + (Number(adjustment.x) || 0) * w * 0.25 * zoom;
    const dy = (h - dh) / 2 + (Number(adjustment.y) || 0) * h * 0.25 * zoom;
    context.drawImage(image, x + dx, y + dy, dw, dh);
  };
  const drawInFrame = (image, x, y, w, h, adjustment) => {
    context.save();
    context.beginPath();
    context.roundRect(x, y, w, h, 34);
    context.clip();
    context.fillStyle = "#e4f2f7";
    context.fillRect(x, y, w, h);
    drawPhoto(image, x, y, w, h, adjustment);
    context.restore();
  };

  context.fillStyle = "#0b234b";
  context.beginPath();
  context.roundRect(382, 43, 316, 58, 30);
  context.fill();
  context.fillStyle = "#ffffff";
  context.textAlign = "center";
  context.font = "bold 24px Arial, sans-serif";
  context.fillText(String(settings.kitchenName || "SPPG - NAILA JASMIN").toLocaleUpperCase("id-ID"), 540, 80, 292);

  const fullDate = menu.tanggal
    ? new Date(`${menu.tanggal}T00:00:00`).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })
    : "Tanggal belum diatur";
  context.fillStyle = "#0b234b";
  context.font = "bold 24px Arial, sans-serif";
  context.fillText(fullDate.toLocaleUpperCase("id-ID"), 540, 126, 900);

  context.fillStyle = "#102d5b";
  const menuTitle = String(menu.namaMenu || "Menu harian").toLocaleUpperCase("id-ID");
  let menuFontSize = 38;
  let menuLines = [];
  do {
    context.font = `bold ${menuFontSize}px Arial, sans-serif`;
    menuLines = wrapPosterText(context, menuTitle, 930);
    if (menuLines.length * menuFontSize * 1.12 <= 82 || menuFontSize <= 14) break;
    menuFontSize -= 2;
  } while (menuFontSize > 12);
  const menuLineHeight = menuFontSize * 1.12;
  const menuLineStart = 306 + Math.max(0, (82 - menuLines.length * menuLineHeight) / 2) + menuFontSize;
  menuLines.forEach((line, index) => context.fillText(line, 540, menuLineStart + index * menuLineHeight, 950));
  drawInFrame(largePhoto, 96, 421, 390, 523, menuPosterPhotoAdjust.besar);
  drawInFrame(smallPhoto, 594, 421, 390, 523, menuPosterPhotoAdjust.kecil);

  const bigAkg = getMenuAkgForPortion(menu, "besar");
  const smallAkg = getMenuAkgForPortion(menu, "kecil");
  const drawAkgValues = (x, akg) => {
    const rows = [
      ["Kalori", `${akg.energi ?? "-"} kkal`, "Karbohidrat", `${akg.karbohidrat ?? "-"} g`],
      ["Lemak", `${akg.lemak ?? "-"} g`, "Protein", `${akg.protein ?? "-"} g`],
      ["Serat", `${akg.serat ?? "-"} g`, "", ""],
    ];
    context.textAlign = "left";
    context.font = "bold 18px Arial, sans-serif";
    rows.forEach((row, index) => {
      const y = 1101 + index * 31;
      context.fillStyle = "#34445c";
      context.fillText(row[0], x + 4, y, 88);
      context.fillStyle = "#0b234b";
      context.fillText(row[1], x + 94, y, 122);
      if (row[2]) {
        context.fillStyle = "#34445c";
        context.fillText(row[2], x + 228, y, 118);
        context.fillStyle = "#0b234b";
        context.fillText(row[3], x + 350, y, 120);
      }
    });
  };
  drawAkgValues(44, smallAkg);
  drawAkgValues(554, bigAkg);

  const pmSnapshot = getMenuPMSnapshot(menu.tanggal).record;
  const totalPM = Number(menu.totalPenerima ?? pmSnapshot?.totalPenerima ?? Math.max(0, Number(menu.porsiBesar || 0) + Number(menu.porsiKecil || 0) - Number(menu.totalSampel || 0)));
  const totalSample = Number(menu.totalSampel ?? pmSnapshot?.totalSampel ?? 0);
  context.save();
  context.fillStyle = "rgba(255, 255, 255, 0.94)";
  context.beginPath();
  context.roundRect(42, 1180, 996, 150, 24);
  context.fill();
  const stats = [
    ["TOTAL PM", totalPM, "#eaf5fb"],
    ["SAMPEL", totalSample, "#eef2ff"],
    ["PORSI BESAR", Number(menu.porsiBesar || 0), "#fff4df"],
    ["PORSI KECIL", Number(menu.porsiKecil || 0), "#fff4df"],
  ];
  const statWidth = 224;
  const statGap = 16;
  const statStartX = 64;
  stats.forEach(([label, value, color], index) => {
    const x = statStartX + index * (statWidth + statGap);
    context.fillStyle = color;
    context.beginPath();
    context.roundRect(x, 1205, statWidth, 100, 14);
    context.fill();
    context.textAlign = "center";
    context.fillStyle = "#52647c";
    context.font = "bold 15px Arial, sans-serif";
    context.fillText(label, x + statWidth / 2, 1242, statWidth - 18);
    context.fillStyle = "#0b234b";
    context.font = "bold 28px Arial, sans-serif";
    context.fillText(Number(value).toLocaleString("id-ID"), x + statWidth / 2, 1282, statWidth - 18);
  });
  context.restore();
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Poster menu gagal dibuat.")), "image/png"));
}
async function getMenuPosterPhotoPreviewUrl(bitmap) {
  if (!bitmap) return "";
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext("2d");
  if (!context) return "";
  context.drawImage(bitmap, 0, 0);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
  return blob ? URL.createObjectURL(blob) : "";
}

async function ensureMenuPosterPhotoPreviewUrls() {
  if (!menuPosterPhotoPreviewUrls.besar && menuPosterPhotoCache.besar)
    menuPosterPhotoPreviewUrls.besar = await getMenuPosterPhotoPreviewUrl(menuPosterPhotoCache.besar);
  if (!menuPosterPhotoPreviewUrls.kecil && menuPosterPhotoCache.kecil)
    menuPosterPhotoPreviewUrls.kecil = await getMenuPosterPhotoPreviewUrl(menuPosterPhotoCache.kecil);
}

function syncMenuPosterPhotoOverlay(portion) {
  const image = document.getElementById(`menuPosterPhoto-${portion}`);
  const adjustment = menuPosterPhotoAdjust[portion];
  if (!image || !adjustment) return;
  image.style.objectPosition = "50% 50%";
  image.style.transform = `translate3d(${adjustment.x * 25}%, ${adjustment.y * 25}%, 0) scale(${adjustment.zoom})`;
  image.style.transformOrigin = "center center";
}

function showMenuPosterModal(menu, blob) {
  if (menuPosterObjectUrl) URL.revokeObjectURL(menuPosterObjectUrl);
  menuPosterBlob = blob;
  menuPosterCurrentMenu = menu;
  menuPosterObjectUrl = URL.createObjectURL(blob);
  menuPosterFilename = `${buildMenuPortionPhotoName(menu.namaMenu, menu.tanggal, "Poster").replace(/\.jpg$/i, ".png")}`;
  let modal = document.getElementById("menuDataDetailModal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "menuDataDetailModal";
    document.body.appendChild(modal);
  }
  modal.className = "fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/55 p-3 backdrop-blur-sm sm:p-5";
  modal.onclick = (event) => { if (event.target === modal) window.closeMenuPosterModal(); };
  const percent = Math.round(menuPosterPreviewZoom * 100);
  const photoOverlay = (portion, url, horizontal) => `<div role="img" aria-label="Geser foto porsi ${portion}; scroll atau pinch untuk memperbesar dan memperkecil" class="absolute z-10 cursor-grab touch-none overflow-hidden rounded-[8%] active:cursor-grabbing" style="left:${horizontal};top:31.19%;width:36.11%;height:38.74%;background:#d8edf5" onpointerdown="startMenuPosterPhotoAdjust(event,'${portion}')" onpointermove="moveMenuPosterPhotoAdjust(event)" onpointerup="finishMenuPosterPhotoAdjust(event)" onpointercancel="finishMenuPosterPhotoAdjust(event)" onwheel="wheelMenuPosterPhoto(event,'${portion}')">${url ? `<img id="menuPosterPhoto-${portion}" src="${url}" alt="" draggable="false" class="pointer-events-none h-full w-full select-none object-cover" style="will-change:transform">` : ""}</div>`;
  modal.innerHTML = `<section class="flex max-h-[96vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="menuPosterTitle"><header class="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4"><div><p class="text-[10px] font-bold uppercase tracking-wider text-violet-700">Poster menu siap dibagikan</p><h2 id="menuPosterTitle" class="mt-1 text-base font-bold text-slate-900">${escapeHtml(menu.namaMenu || "Menu harian")}</h2><p class="mt-1 text-xs text-slate-500">${escapeHtml(formatDateID(menu.tanggal || ""))}</p></div><button type="button" onclick="closeMenuPosterModal()" class="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200" aria-label="Tutup"><i class="fa-solid fa-xmark"></i></button></header><div class="flex items-center justify-center gap-2 border-b border-slate-100 px-3 py-2"><span class="mr-1 text-[11px] font-semibold text-slate-500">Zoom poster</span><button type="button" onclick="zoomMenuPosterPreview(-0.15)" class="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200" aria-label="Zoom keluar"><i class="fa-solid fa-minus"></i></button><span id="menuPosterZoomPercent" class="w-12 text-center text-xs font-bold text-slate-700">${percent}%</span><button type="button" onclick="zoomMenuPosterPreview(0.15)" class="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200" aria-label="Zoom masuk"><i class="fa-solid fa-plus"></i></button></div><div id="menuPosterViewport" class="min-h-0 flex-1 overflow-auto bg-slate-100 p-3 sm:p-4"><div id="menuPosterCanvasWrapper" class="relative mx-auto shadow-md" style="width:min(100%, calc(54vh * 0.8));aspect-ratio:4/5;transform:scale(${menuPosterPreviewZoom});transform-origin:top center"><img id="menuPosterPreviewImage" src="${menuPosterObjectUrl}" alt="Poster menu ${escapeHtml(menu.namaMenu || "")}" class="pointer-events-none absolute inset-0 h-full w-full rounded-xl">${photoOverlay("besar", menuPosterPhotoPreviewUrls.besar, "8.89%")}${photoOverlay("kecil", menuPosterPhotoPreviewUrls.kecil, "55%")}</div></div><p class="border-t border-slate-100 px-4 py-2 text-center text-[11px] text-slate-500">Seret foto untuk menggeser · Scroll atau pinch tepat di foto untuk mengubah ukurannya</p><footer class="flex flex-wrap justify-end gap-2 border-t border-slate-100 px-4 py-3"><button type="button" onclick="downloadMenuPoster()" class="rounded-xl bg-slate-100 px-4 py-2.5 text-xs font-bold text-slate-700"><i class="fa-solid fa-download mr-1"></i>Unduh foto</button><button type="button" onclick="shareMenuPoster()" class="rounded-xl bg-violet-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-violet-800"><i class="fa-solid fa-share-nodes mr-1"></i>Bagikan foto</button></footer></section>`;
  syncMenuPosterPhotoOverlay("besar");
  syncMenuPosterPhotoOverlay("kecil");
}

window.zoomMenuPosterPreview = function (delta) {
  menuPosterPreviewZoom = Math.min(1.9, Math.max(0.55, menuPosterPreviewZoom + Number(delta || 0)));
  const image = document.getElementById("menuPosterCanvasWrapper");
  const label = document.getElementById("menuPosterZoomPercent");
  if (image) image.style.transform = `scale(${menuPosterPreviewZoom})`;
  if (label) label.textContent = `${Math.round(menuPosterPreviewZoom * 100)}%`;
};

function scheduleMenuPosterRender() {
  window.clearTimeout(menuPosterRenderTimer);
  menuPosterRenderTimer = window.setTimeout(async () => {
    if (!menuPosterCurrentMenu) return;
    try {
      const imageBlob = await buildMenuPosterImage(menuPosterCurrentMenu);
      if (!menuPosterCurrentMenu) return;
      menuPosterBlob = imageBlob;
      if (menuPosterObjectUrl) URL.revokeObjectURL(menuPosterObjectUrl);
      menuPosterObjectUrl = URL.createObjectURL(imageBlob);
      const image = document.getElementById("menuPosterPreviewImage");
      if (image) image.src = menuPosterObjectUrl;
    } catch (error) {
      console.error("Gagal memperbarui foto poster:", error);
      showToast(error.message || "Foto poster gagal diperbarui.", "error");
    }
  }, 220);
}

window.startMenuPosterPhotoAdjust = function (event, portion) {
  if (!["besar", "kecil"].includes(portion)) return;
  event.preventDefault();
  event.currentTarget.setPointerCapture?.(event.pointerId);
  menuPosterPointers.set(event.pointerId, { portion, x: event.clientX, y: event.clientY });
  const samePortion = [...menuPosterPointers.values()].filter((pointer) => pointer.portion === portion);
  if (samePortion.length >= 2) {
    const [first, second] = samePortion;
    menuPosterGesture = {
      portion,
      mode: "pinch",
      startZoom: menuPosterPhotoAdjust[portion].zoom,
      startDistance: Math.max(1, Math.hypot(first.x - second.x, first.y - second.y)),
    };
  } else {
    const rect = event.currentTarget.getBoundingClientRect();
    menuPosterGesture = {
      portion,
      mode: "drag",
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      width: Math.max(1, rect.width),
      height: Math.max(1, rect.height),
      offsetX: menuPosterPhotoAdjust[portion].x,
      offsetY: menuPosterPhotoAdjust[portion].y,
    };
  }
};

window.moveMenuPosterPhotoAdjust = function (event) {
  const pointer = menuPosterPointers.get(event.pointerId);
  if (!pointer || !menuPosterGesture) return;
  event.preventDefault();
  pointer.x = event.clientX;
  pointer.y = event.clientY;
  const adjustment = menuPosterPhotoAdjust[menuPosterGesture.portion];
  if (menuPosterGesture.mode === "pinch") {
    const points = [...menuPosterPointers.values()].filter((item) => item.portion === menuPosterGesture.portion);
    if (points.length >= 2) {
      const distance = Math.max(1, Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y));
      adjustment.zoom = Math.min(2.5, Math.max(0.65, menuPosterGesture.startZoom * distance / menuPosterGesture.startDistance));
    }
  } else if (event.pointerId === menuPosterGesture.pointerId) {
    adjustment.x = Math.min(1, Math.max(-1, menuPosterGesture.offsetX + (event.clientX - menuPosterGesture.startX) / menuPosterGesture.width * 4 / adjustment.zoom));
    adjustment.y = Math.min(1, Math.max(-1, menuPosterGesture.offsetY + (event.clientY - menuPosterGesture.startY) / menuPosterGesture.height * 4 / adjustment.zoom));
  }
  syncMenuPosterPhotoOverlay(menuPosterGesture.portion);
};

window.finishMenuPosterPhotoAdjust = function (event) {
  menuPosterPointers.delete(event.pointerId);
  if (menuPosterPointers.size) {
    const [pointerId, pointer] = menuPosterPointers.entries().next().value;
    const rect = event.currentTarget.getBoundingClientRect();
    menuPosterGesture = {
      portion: pointer.portion,
      mode: "drag",
      pointerId,
      startX: pointer.x,
      startY: pointer.y,
      width: Math.max(1, rect.width),
      height: Math.max(1, rect.height),
      offsetX: menuPosterPhotoAdjust[pointer.portion].x,
      offsetY: menuPosterPhotoAdjust[pointer.portion].y,
    };
  } else {
    menuPosterGesture = null;
  }
  scheduleMenuPosterRender();
};

window.wheelMenuPosterPhoto = function (event, portion) {
  event.preventDefault();
  const adjustment = menuPosterPhotoAdjust[portion];
  adjustment.zoom = Math.min(2.5, Math.max(0.65, adjustment.zoom + (event.deltaY < 0 ? 0.08 : -0.08)));
  syncMenuPosterPhotoOverlay(portion);
  scheduleMenuPosterRender();
};

window.closeMenuPosterModal = function () {
  document.getElementById("menuDataDetailModal")?.remove();
  if (menuPosterObjectUrl) URL.revokeObjectURL(menuPosterObjectUrl);
  menuPosterObjectUrl = "";
  menuPosterBlob = null;
  menuPosterCurrentMenu = null;
  menuPosterPreviewZoom = 1;
  menuPosterPhotoAdjust = { besar: { zoom: 1, x: 0, y: 0 }, kecil: { zoom: 1, x: 0, y: 0 } };
  menuPosterPhotoCache = { key: "", besar: null, kecil: null };
  Object.values(menuPosterPhotoPreviewUrls).forEach((url) => { if (url) URL.revokeObjectURL(url); });
  menuPosterPhotoPreviewUrls = { besar: "", kecil: "" };
  menuPosterPointers.clear();
  menuPosterGesture = null;
  window.clearTimeout(menuPosterRenderTimer);
};

window.downloadMenuPoster = function () {
  if (!menuPosterBlob) return showToast("Poster menu belum tersedia.", "error");
  const link = document.createElement("a");
  link.href = menuPosterObjectUrl;
  link.download = menuPosterFilename;
  document.body.appendChild(link);
  link.click();
  link.remove();
};

window.shareMenuPoster = async function () {
  if (!menuPosterBlob) return showToast("Poster menu belum tersedia.", "error");
  const file = new File([menuPosterBlob], menuPosterFilename, { type: "image/png" });
  try {
    if (navigator.share && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: "Menu Harian", text: "Poster menu harian SPPG" });
      return;
    }
  } catch (error) {
    if (error?.name === "AbortError") return;
  }
  window.downloadMenuPoster();
  openWhatsAppMessage("Poster menu harian sudah diunduh. Lampirkan foto tersebut di WhatsApp sebelum mengirim.");
};

window.openMenuSharePreview = async function (menuId) {
  const menu = (window.appState.menus || []).find((item) => String(item.id) === String(menuId));
  if (!menu) return showToast("Data menu tidak ditemukan.", "error");
  if (String(menuPosterCurrentMenu?.id || "") !== String(menu.id || "")) {
    Object.values(menuPosterPhotoPreviewUrls).forEach((url) => { if (url) URL.revokeObjectURL(url); });
    menuPosterPhotoPreviewUrls = { besar: "", kecil: "" };
    menuPosterPhotoAdjust = { besar: { zoom: 1, x: 0, y: 0 }, kecil: { zoom: 1, x: 0, y: 0 } };
    menuPosterPhotoCache = { key: "", besar: null, kecil: null };
  }
  let loadingModal = document.getElementById("menuDataDetailModal");
  if (!loadingModal) {
    loadingModal = document.createElement("div");
    loadingModal.id = "menuDataDetailModal";
    document.body.appendChild(loadingModal);
  }
  loadingModal.className = "fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-sm";
  loadingModal.innerHTML = `<section class="w-full max-w-sm rounded-3xl bg-white p-7 text-center shadow-2xl" role="status" aria-live="polite"><div class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-50 text-violet-700"><i class="fa-solid fa-spinner fa-spin text-xl"></i></div><h2 class="mt-4 text-base font-bold text-slate-900">Membuat poster PNG</h2><p class="mt-1 text-sm text-slate-500">Menggabungkan foto porsi, menu, dan nilai gizi.</p></section>`;
  try {
    const imageBlob = await buildMenuPosterImage(menu);
    await ensureMenuPosterPhotoPreviewUrls();
    showMenuPosterModal(menu, imageBlob);
  } catch (error) {
    loadingModal.remove();
    console.error("Gagal membuat poster menu:", error);
    showToast(error.message || "Poster menu gagal dibuat.", "error");
  }
};

window.shareMenuData = async function (menuId) { return window.openMenuSharePreview(menuId); };

window.shareMenuAKGWhatsApp = function (menuId) {
  const menu = window.appState.menus.find(
    (item) => String(item.id) === String(menuId),
  );
  if (!menu) return showToast("Menu tidak ditemukan.", "error");
  openWhatsAppMessage(buildMenuAKGWhatsAppMessage(menu));
};

window.shareMenuPurchaseOrderWhatsApp = async function (menuId) {
  const menu = window.appState.menus.find(
    (item) => String(item.id) === String(menuId),
  );
  if (!menu) return showToast("Menu tidak ditemukan.", "error");
  const order = (window.appState.purchaseOrders || [])
    .filter((item) => String(item.menuId || "") === String(menu.id))
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")))[0];
  if (!order) return showToast("PO belum tersimpan untuk menu ini.", "error");

  try {
    const imageBlob = await buildPurchaseOrderShareImage({
      ...order,
      items: Array.isArray(order.items) ? order.items : [],
    });
    showPurchaseOrderShareModal(order, imageBlob);
  } catch (error) {
    console.error("Gagal membuat gambar PO untuk dibagikan:", error);
    showToast(error.message || "Gambar PO gagal dibuat.", "error");
  }
};

window.deleteMenu = async function (menuId) {
  if (window.appState.access?.role === USER_ROLES.ACCOUNTANT) return showToast("Role Akuntan hanya dapat melihat Menu & PO", "error");
  const menu = window.appState.menus.find((item) => item.id === menuId);
  if (!menu || !(await showConfirmModal(`Hapus menu "${menu.namaMenu}"?`, "Ya, hapus menu"))) return;
  try {
    await deleteDoc(doc(db, "menus", menuId));
    await showSuccessModal("Menu berhasil dihapus.");
  } catch (error) {
    console.error("Gagal menghapus menu:", error);
    showToast(error.message || "Menu gagal dihapus", "error");
  }
};

function purchaseOrderCatalogItems() {
  return [...(window.appState.masterBarang || [])]
    .filter((item) => item.kategori === "bahan_baku")
    .sort((a, b) =>
      String(a.nama || "").localeCompare(
        String(b.nama || ""),
        "id",
      ),
    );
}

function getPurchaseOrderCatalogItem(id) {
  return purchaseOrderCatalogItems().find(
    (item) => String(item.id) === String(id || ""),
  );
}

function getPurchaseOrderCatalogSupplier(item) {
  return getSppDefaultSupplier(null, item);
}

function getPurchaseOrderCatalogPrice(item) {
  if (
    !item ||
    item.harga === null ||
    item.harga === undefined ||
    item.harga === ""
  )
    return null;
  const price = Number(item.harga);
  return Number.isFinite(price) && price >= 0 ? price : null;
}

function getPurchaseOrderRowPrice(row, item) {
  const savedPrice = row?.dataset.savedUnitPrice;
  if (savedPrice !== undefined && savedPrice !== "")
    return Number.isFinite(Number(savedPrice)) ? Number(savedPrice) : null;
  return getPurchaseOrderCatalogPrice(item);
}

function getPurchaseOrderRowSupplier(row, item) {
  if (row?.dataset.savedSupplier === "true") {
    const savedSupplier = {
      id: row.dataset.supplierId || "",
      nama: row.dataset.supplierName || "",
      alamat: row.dataset.supplierAddress || "",
      kontak: row.dataset.supplierContact || "",
    };
    if (
      savedSupplier.nama &&
      savedSupplier.nama !== "Beberapa Supplier"
    )
      return savedSupplier;
  }
  return item ? getPurchaseOrderCatalogSupplier(item) : null;
}

function getMenuPMSnapshot(date) {
  const today = getLocalDateString();
  if (!date) return { record: null, message: "Pilih tanggal menu." };
  if (date === today) {
    if (!window.appState.pmsLoaded)
      return { record: null, loading: true, message: "Memuat data PM..." };
    if (window.appState.pmsError)
      return { record: null, message: window.appState.pmsError };
    return { record: buildDailyPMSnapshot(window.appState.pms, date) };
  }
  if (!window.appState.pmDailyHistoryLoaded)
    return { record: null, loading: true, message: "Memuat rekap PM..." };
  if (window.appState.pmDailyHistoryError)
    return { record: null, message: window.appState.pmDailyHistoryError };
  const record = (window.appState.pmDailyHistory || []).find(
    (item) => String(item.date || item.id) === date,
  );
  return record
    ? { record }
    : { record: null, message: "Belum ada rekap PM untuk tanggal menu ini." };
}

window.updateMenuPMCounts = function () {
  const date = document.getElementById("menuTanggal")?.value || "";
  const result = getMenuPMSnapshot(date);
  const large = document.getElementById("menuPorsiBesar");
  const small = document.getElementById("menuPorsiKecil");
  if (large) large.value = result.record ? String(result.record.porsiBesar || 0) : "";
  if (small) small.value = result.record ? String(result.record.porsiKecil || 0) : "";
  return result;
};

function updatePurchaseOrderPMValues() {
  const date = document.getElementById("purchaseOrderMenuDate")?.value || "";
  const summaryDate = document.getElementById("menuPMDate");
  if (date && summaryDate && summaryDate.value !== date) {
    summaryDate.value = date;
    renderMenuPMSummary();
  }
  const result = getMenuPMSnapshot(date);
  const large = document.getElementById("purchaseOrderPorsiBesar");
  const small = document.getElementById("purchaseOrderPorsiKecil");
  const status = document.getElementById("purchaseOrderPortionStatus");
  if (large) {
    large.textContent = result.record
      ? Number(result.record.porsiBesar || 0).toLocaleString("id-ID")
      : "-";
  }
  if (small) {
    small.textContent = result.record
      ? Number(result.record.porsiKecil || 0).toLocaleString("id-ID")
      : "-";
  }
  if (status) {
    status.textContent =
      result.message ||
      `Jumlah porsi diambil otomatis dari rekap Penerima Manfaat tanggal ${formatDateID(date)}.`;
    status.className = result.record
      ? "mt-2 text-[10px] text-slate-500"
      : result.loading
        ? "mt-2 text-[10px] text-sky-700"
        : "mt-2 text-[10px] text-rose-700";
  }
  renderPurchaseOrderBudget();
  return result;
}

window.updatePurchaseOrderPMValues = updatePurchaseOrderPMValues;

function getMenuAkgForPortion(menu, portion) {
  const suffix = portion === "besar" ? "Besar" : "Kecil";
  const saved = menu?.[`akgPorsi${suffix}`];
  if (saved && typeof saved === "object") return saved;
  if (portion === "besar") {
    return {
      energi: menu?.energi ?? "",
      protein: menu?.protein ?? "",
      lemak: menu?.lemak ?? "",
      karbohidrat: menu?.karbohidrat ?? "",
      serat: menu?.serat ?? "",
    };
  }
  return {};
}

function setManualAkgPercentageInputs(idPrefix, portion, percentages = {}) {
  const suffix = portion === "besar" ? "Besar" : "Kecil";
  for (const field of ["energi", "protein", "lemak", "karbohidrat", "serat"]) {
    const input = document.getElementById(
      `${idPrefix}${suffix}Persentase${field[0].toUpperCase()}${field.slice(1)}`,
    );
    if (input) input.value = percentages[field] ?? "";
  }
}

function readManualAkgPercentages(idPrefix, portion) {
  const suffix = portion === "besar" ? "Besar" : "Kecil";
  const percentages = {};
  for (const field of ["energi", "protein", "lemak", "karbohidrat", "serat"]) {
    const input = document.getElementById(
      `${idPrefix}${suffix}Persentase${field[0].toUpperCase()}${field.slice(1)}`,
    );
    if (!input) return null;
    const rawValue = input.value.trim();
    if (!rawValue) continue;
    const value = Number(rawValue);
    if (!Number.isFinite(value) || value < 0) return null;
    percentages[field] = value;
  }
  return percentages;
}

function setPurchaseOrderAkgInputs(menu, portion) {
  const suffix = portion === "besar" ? "Besar" : "Kecil";
  const akg = getMenuAkgForPortion(menu, portion);
  for (const field of ["energi", "protein", "lemak", "karbohidrat", "serat"]) {
    const input = document.getElementById(
      `purchaseOrderAkg${suffix}${field[0].toUpperCase()}${field.slice(1)}`,
    );
    if (input) input.value = akg[field] ?? "";
  }
  setManualAkgPercentageInputs("purchaseOrderAkg", portion, akg.persentase);
}

function readPurchaseOrderAkg(portion) {
  const suffix = portion === "besar" ? "Besar" : "Kecil";
  const akg = {};
  for (const field of ["energi", "protein", "lemak", "karbohidrat", "serat"]) {
    const input = document.getElementById(
      `purchaseOrderAkg${suffix}${field[0].toUpperCase()}${field.slice(1)}`,
    );
    if (!input || input.value.trim() === "") return null;
    const value = Number(input.value);
    if (!Number.isFinite(value) || value < 0) return null;
    akg[field] = value;
  }
  const percentages = readManualAkgPercentages("purchaseOrderAkg", portion);
  if (!percentages) return null;
  return { ...akg, persentase: percentages };
}

function getPurchaseOrderPagu() {
  const date = document.getElementById("purchaseOrderMenuDate")?.value || "";
  const today = getLocalDateString();
  if (!date) return { value: null, message: "Tanggal menu belum tersedia." };
  if (date === today) {
    if (!window.appState.pmsLoaded) return { value: null, loading: true };
    if (window.appState.pmsError)
      return { value: null, message: window.appState.pmsError };
    return {
      value: Number(buildDailyPMSnapshot(window.appState.pms, date).totalPagu),
    };
  }
  if (!window.appState.pmDailyHistoryLoaded)
    return { value: null, loading: true };
  if (window.appState.pmDailyHistoryError)
    return { value: null, message: window.appState.pmDailyHistoryError };
  const record = (window.appState.pmDailyHistory || []).find(
    (item) => String(item.date || item.id) === date,
  );
  return record
    ? { value: Number(record.totalPagu || 0) }
    : { value: null, message: "Belum ada rekap pagu PM untuk tanggal menu." };
}

function calculatePurchaseOrderTotal() {
  const rows = [
    ...document.querySelectorAll(
      "#purchaseOrderItems [data-purchase-order-line]",
    ),
  ];
  let total = 0;
  for (const row of rows) {
    const item = getPurchaseOrderCatalogItem(
      row.querySelector(".purchase-order-item-select")?.value,
    );
    const quantity = Number(
      row.querySelector(".purchase-order-item-quantity")?.value,
    );
    const price = getPurchaseOrderRowPrice(row, item);
    if (
      !item ||
      !Number.isFinite(quantity) ||
      quantity <= 0 ||
      !Number.isFinite(price) ||
      price < 0
    )
      continue;
    total += quantity * price;
  }
  return total;
}

function renderPurchaseOrderSupplier() {
  const display = document.getElementById("purchaseOrderSupplierDisplay");
  const notice = document.getElementById("purchaseOrderSupplierNotice");
  if (!display) return null;
  const rows = [
    ...document.querySelectorAll(
      "#purchaseOrderItems [data-purchase-order-line]",
    ),
  ];
  const selected = rows
    .map((row) => ({
      item: getPurchaseOrderCatalogItem(
        row.querySelector(".purchase-order-item-select")?.value,
      ),
      supplier: getPurchaseOrderRowSupplier(
        row,
        getPurchaseOrderCatalogItem(
          row.querySelector(".purchase-order-item-select")?.value,
        ),
      ),
    }))
    .filter((entry) => entry.item);
  if (!selected.length) {
    display.textContent = "Pilih barang";
    if (notice) {
      const catalogItems = purchaseOrderCatalogItems();
      notice.textContent = catalogItems.length
        ? "Supplier akan terisi setelah barang dipilih."
        : "Barang belum tersedia. Tambahkan bahan baku terlebih dahulu di Master Barang.";
      notice.className = `mt-1 text-[10px] ${catalogItems.length ? "text-slate-500" : "text-amber-700"}`;
    }
    return null;
  }
  const suppliers = selected.map((entry) => entry.supplier);
  if (suppliers.some((supplier) => !supplier)) {
    display.textContent = "Supplier belum diatur";
    if (notice) {
      notice.textContent =
        "Lengkapi supplier default pada setiap Master Barang yang dipilih.";
      notice.className = "mt-1 text-[10px] text-rose-700";
    }
    return null;
  }
  const uniqueSuppliers = [
    ...new Map(
      suppliers.map((supplier) => [String(supplier.id), supplier]),
    ).values(),
  ];
  display.textContent = uniqueSuppliers
    .map((supplier) => supplier.nama || "Supplier")
    .join(", ");
  if (notice) {
    notice.textContent =
      "Supplier tiap barang terisi otomatis dari Master Barang.";
    notice.className = "mt-1 text-[10px] text-emerald-700";
  }
  return uniqueSuppliers;
}

function renderPurchaseOrderBudget() {
  const budgetLabel = document.getElementById("purchaseOrderBudget");
  const remainingLabel = document.getElementById("purchaseOrderRemaining");
  const note = document.getElementById("purchaseOrderBudgetNote");
  if (!budgetLabel || !remainingLabel) return;
  const budget = getPurchaseOrderPagu();
  if (budget.loading) {
    budgetLabel.textContent = "Memuat...";
    remainingLabel.textContent = "-";
    remainingLabel.classList.remove("text-rose-700");
    remainingLabel.classList.add("text-emerald-900");
    if (note) {
      note.textContent = "Memuat pagu PM...";
      note.className = "text-[10px] text-slate-500";
    }
    return;
  }
  if (budget.value === null) {
    budgetLabel.textContent = "-";
    remainingLabel.textContent = "-";
    budgetLabel.title = budget.message || "";
    remainingLabel.classList.remove("text-rose-700");
    remainingLabel.classList.add("text-emerald-900");
    if (note) {
      note.textContent =
        budget.message || "Pagu PM tidak tersedia untuk tanggal menu ini.";
      note.className = "text-[10px] text-amber-700";
    }
    return;
  }
  const total = calculatePurchaseOrderTotal();
  const remaining = budget.value - total;
  budgetLabel.textContent = formatRupiah(budget.value);
  budgetLabel.title = "";
  remainingLabel.textContent = formatRupiahSigned(remaining);
  remainingLabel.classList.toggle("text-rose-700", remaining < 0);
  remainingLabel.classList.toggle("text-emerald-900", remaining >= 0);
  if (note) {
    note.textContent = `Pagu dihitung dari porsi tanggal ${formatDateID(document.getElementById("purchaseOrderMenuDate")?.value || "")}.`;
    note.className = "text-[10px] text-slate-500";
  }
}

window.refreshPurchaseOrderOptions = function () {
  const items = purchaseOrderCatalogItems();
  const placeholder = items.length
    ? "Pilih dari Master Barang"
    : "Belum ada bahan baku di Master Barang";
  const options = items
    .map(
      (item) =>
        `<option value="${escapeHtml(item.id)}">${escapeHtml(item.nama || "Barang")} - ${escapeHtml(item.satuan || "-")}</option>`,
    )
    .join("");
  document.querySelectorAll(".purchase-order-item-select").forEach((select) => {
    const selectedItem = select.value;
    select.innerHTML = `<option value="">${placeholder}</option>${options}`;
    select.value = selectedItem;
    if (selectedItem) window.updatePurchaseOrderItem(select, false);
  });
  renderPurchaseOrderSupplier();
  window.updatePurchaseOrderTotal();
};

window.openPurchaseOrderModal = function (menuId = "") {
  const role = window.appState.access?.role;
  if (
    ![
      USER_ROLES.SUPER_ADMIN,
      USER_ROLES.LOGISTICS,
      USER_ROLES.ASLAP,
      USER_ROLES.NUTRITIONIST,
    ].includes(role)
  ) {
    return showToast("Role Anda tidak dapat membuat Purchase Order", "error");
  }
  if (!window.appState.masterBarangLoaded || !window.appState.suppliersLoaded)
    return showToast("Master barang dan supplier masih dimuat. Coba kembali sebentar lagi.", "info");
  if (window.appState.masterBarangError)
    return showToast(window.appState.masterBarangError, "error");
  if (window.appState.suppliersError)
    return showToast(window.appState.suppliersError, "error");

  const menu = window.appState.menus.find(
    (item) => String(item.id) === String(menuId),
  );
  if (menuId && !menu)
    return showToast("Menu tidak ditemukan. Muat ulang halaman.", "error");
  if (menuId && !window.appState.purchaseOrdersLoaded)
    return showToast("Rincian PO masih dimuat. Coba kembali sebentar lagi.", "info");
  if (window.appState.purchaseOrdersError)
    return showToast(window.appState.purchaseOrdersError, "error");
  const existingOrder = menuId
    ? [...(window.appState.purchaseOrders || [])]
        .filter((order) => String(order.menuId) === String(menuId))
        .sort((a, b) =>
          String(b.updatedAt || b.createdAt || b.date || "").localeCompare(
            String(a.updatedAt || a.createdAt || a.date || ""),
          ),
        )[0] || null
    : null;
  const savedOrderItems = Array.isArray(existingOrder?.items)
    ? existingOrder.items
    : [];
  if (savedOrderItems.length > 100)
    return showToast(
      "PO ini memiliki lebih dari 100 jenis barang dan tidak dapat diedit dari formulir.",
      "error",
    );
  const catalogForSavedItem = (savedItem) =>
    getPurchaseOrderCatalogItem(savedItem.masterItemId) ||
    purchaseOrderCatalogItems().find(
      (item) =>
        String(item.nama || "").trim().toLocaleLowerCase("id-ID") ===
          String(savedItem.nama || "").trim().toLocaleLowerCase("id-ID") &&
        String(item.satuan || "") === String(savedItem.satuan || ""),
    );
  const missingCatalogItem = savedOrderItems.find((savedItem) => {
    const catalogItem = catalogForSavedItem(savedItem);
    return !catalogItem;
  });
  if (missingCatalogItem)
    return showToast(
      `Barang "${missingCatalogItem.nama || "PO"}" tidak ditemukan di Master Barang. Pulihkan atau tambahkan kembali sebelum mengedit PO.`,
      "error",
    );
  const menuDate =
    existingOrder?.menuDate ||
    menu?.tanggal ||
    document.getElementById("menuPMDate")?.value ||
    getLocalDateString();
  if (!purchaseOrderCatalogItems().length)
    return showToast(
      "Belum ada bahan baku di Master Barang. Tambahkan katalog bahan baku terlebih dahulu.",
      "error",
    );

  const form = document.getElementById("purchaseOrderForm");
  const modal = document.getElementById("purchaseOrderModal");
  const itemContainer = document.getElementById("purchaseOrderItems");
  if (!form || !modal || !itemContainer) return;
  form.reset();
  document.getElementById("purchaseOrderId").value = existingOrder?.id || "";
  document.getElementById("purchaseOrderModalTitle").textContent = existingOrder
    ? `Edit Menu & PO: ${menu?.namaMenu || existingOrder.menuName || "Menu"}`
    : menu
      ? `Tambah PO: ${menu.namaMenu || "Menu"}`
    : "Tambah Menu & PO";
  const buttonLabel = document.getElementById("createPurchaseOrderBtnLabel");
  if (buttonLabel)
    buttonLabel.textContent = existingOrder
      ? "Simpan Perubahan Menu & PO"
      : "Simpan Menu & PO";
  document.getElementById("purchaseOrderMenuId").value = menu?.id || "";
  document.getElementById("purchaseOrderMenuName").value =
    existingOrder?.menuName || menu?.namaMenu || "";
  document.getElementById("purchaseOrderDate").value =
    existingOrder?.date || getLocalDateString();
  document.getElementById("purchaseOrderMenuDate").value = menuDate;
  const menuSnapshot = {
    ...menu,
    ...(existingOrder?.menuAkg || {}),
    akgPorsiBesar:
      existingOrder?.menuAkg?.akgPorsiBesar || menu?.akgPorsiBesar,
    akgPorsiKecil:
      existingOrder?.menuAkg?.akgPorsiKecil || menu?.akgPorsiKecil,
  };
  setPurchaseOrderAkgInputs(menuSnapshot, "besar");
  setPurchaseOrderAkgInputs(menuSnapshot, "kecil");
  resetPurchaseOrderPortionPhotos(menuSnapshot);
  document.getElementById("purchaseOrderNote").value =
    existingOrder?.catatan || "";
  updatePurchaseOrderPMValues();
  itemContainer.innerHTML = "";
  window.refreshPurchaseOrderOptions();
  if (savedOrderItems.length) {
    savedOrderItems.forEach((savedItem) => {
      window.addPurchaseOrderItem();
      const row = itemContainer.querySelector(
        "[data-purchase-order-line]:last-child",
      );
      if (!row) return;
      const itemSelect = row.querySelector(".purchase-order-item-select");
      itemSelect.value = String(catalogForSavedItem(savedItem)?.id || "");
      window.updatePurchaseOrderItem(itemSelect, false);
      const supplier = savedItem.supplier || existingOrder?.supplier || {};
      row.dataset.existingBarangId = String(savedItem.barangId || "");
      row.dataset.savedUnitPrice =
        savedItem.hargaSatuan === null || savedItem.hargaSatuan === undefined
          ? ""
          : String(savedItem.hargaSatuan);
      row.dataset.savedSupplier = "true";
      row.dataset.supplierId = String(supplier.id || "");
      row.dataset.supplierName = String(supplier.nama || "");
      row.dataset.supplierAddress = String(
        supplier.alamat || supplier.address || "",
      );
      row.dataset.supplierContact = String(supplier.kontak || "");
      row.querySelector(".purchase-order-item-quantity").value =
        String(savedItem.jumlah || "");
      row.querySelector(".purchase-order-item-type").value =
        ["Utama", "Tambahan"].includes(savedItem.tipe)
          ? savedItem.tipe
          : "Utama";
      row.querySelector(".purchase-order-item-price").value =
        Number.isFinite(Number(savedItem.hargaSatuan))
          ? formatRupiah(Number(savedItem.hargaSatuan))
          : "";
      row.querySelector(".purchase-order-item-supplier").textContent =
        supplier.nama || "Belum diatur";
    });
  } else {
    window.addPurchaseOrderItem();
  }
  document.getElementById("purchaseOrderNote").value =
    existingOrder?.catatan || "";
  window.updatePurchaseOrderTotal();
  renderPurchaseOrderBudget();
  modal.classList.remove("hidden");
  modal.classList.add("flex");
};

window.closePurchaseOrderModal = function () {
  const modal = document.getElementById("purchaseOrderModal");
  modal?.classList.add("hidden");
  modal?.classList.remove("flex");
  resetPurchaseOrderPortionPhotos();
};

window.addPurchaseOrderItem = function () {
  const container = document.getElementById("purchaseOrderItems");
  if (!container) return;
  const items = purchaseOrderCatalogItems();
  if (!items.length) {
    container.innerHTML = `<p class="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">Belum ada bahan baku di Master Barang. Tambahkan katalog bahan baku terlebih dahulu.</p>`;
    return;
  }
  if (container.querySelectorAll("[data-purchase-order-line]").length >= 100) {
    showToast("Maksimal 100 jenis barang dalam satu PO.", "error");
    return;
  }
  const row = document.createElement("div");
  row.className =
    "grid grid-cols-1 gap-2 rounded-xl border border-slate-100 bg-slate-50 p-3 sm:grid-cols-12";
  row.dataset.purchaseOrderLine = "true";
  row.innerHTML = `
    <div class="sm:col-span-4">
      <label class="mb-1 block text-[10px] font-semibold text-slate-600">Barang</label>
      <select class="purchase-order-item-select w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs" required onchange="updatePurchaseOrderItem(this)">
        <option value="">Pilih dari Master Barang</option>
        ${items
          .map(
            (item) =>
              `<option value="${escapeHtml(item.id)}">${escapeHtml(item.nama || "Barang")} - ${escapeHtml(item.satuan || "-")}</option>`,
          )
          .join("")}
      </select>
      <p class="mt-1 text-[10px] text-slate-500">Satuan: <span class="purchase-order-item-unit">-</span></p>
    </div>
    <div class="sm:col-span-2">
      <label class="mb-1 block text-[10px] font-semibold text-slate-600">Jumlah</label>
      <input class="purchase-order-item-quantity w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs" type="number" min="0.001" step="any" required placeholder="Jumlah" oninput="updatePurchaseOrderTotal()" />
    </div>
    <div class="sm:col-span-2">
      <label class="mb-1 block text-[10px] font-semibold text-slate-600">Harga satuan</label>
      <input class="purchase-order-item-price w-full rounded-lg border border-slate-200 bg-slate-100 px-3 py-2.5 text-xs text-slate-700" type="text" readonly placeholder="Dari Master Barang" />
      <p class="mt-1 text-[10px] text-slate-500">Supplier: <span class="purchase-order-item-supplier font-semibold text-slate-700">-</span></p>
      <p class="purchase-order-item-price-note mt-1 text-[10px] text-rose-700"></p>
    </div>
    <div class="sm:col-span-2">
      <label class="mb-1 block text-[10px] font-semibold text-slate-600">Tipe bahan</label>
      <select class="purchase-order-item-type w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs">
        <option value="Utama">Utama</option>
        <option value="Tambahan">Tambahan</option>
      </select>
    </div>
    <div class="flex items-end justify-between gap-2 sm:col-span-2">
      <p class="pb-2 text-[10px] text-slate-500">Subtotal<br /><strong class="purchase-order-item-total text-xs text-slate-800">-</strong></p>
      <button type="button" onclick="removePurchaseOrderItem(this)" class="mb-1 rounded-lg p-2 text-rose-600 hover:bg-rose-50" title="Hapus barang" aria-label="Hapus barang">
        <i class="fa-solid fa-trash-can"></i>
      </button>
    </div>`;
  container.appendChild(row);
};

window.removePurchaseOrderItem = function (button) {
  const container = document.getElementById("purchaseOrderItems");
  button?.closest("[data-purchase-order-line]")?.remove();
  if (container && !container.querySelector("[data-purchase-order-line]"))
    window.addPurchaseOrderItem();
  renderPurchaseOrderSupplier();
  window.updatePurchaseOrderTotal();
};

window.updatePurchaseOrderItem = function (select, resetQuantity = true) {
  const row = select?.closest("[data-purchase-order-line]");
  const item = getPurchaseOrderCatalogItem(select?.value);
  if (!row) return;
  if (resetQuantity) {
    delete row.dataset.existingBarangId;
    delete row.dataset.savedUnitPrice;
    delete row.dataset.savedSupplier;
    delete row.dataset.supplierAddress;
    delete row.dataset.supplierContact;
  }
  row.querySelector(".purchase-order-item-unit").textContent =
    item?.satuan || "-";
  const quantity = row.querySelector(".purchase-order-item-quantity");
  if (quantity && resetQuantity)
    quantity.value =
      item && Number(item.kebutuhan) > 0 ? String(Number(item.kebutuhan)) : "";
  const price = row.querySelector(".purchase-order-item-price");
  const catalogPrice = getPurchaseOrderRowPrice(row, item);
  if (price)
    price.value = catalogPrice === null ? "" : formatRupiah(catalogPrice);
  const supplier = getPurchaseOrderRowSupplier(row, item);
  const supplierLabel = row.querySelector(".purchase-order-item-supplier");
  if (supplierLabel) supplierLabel.textContent = supplier?.nama || "Belum diatur";
  const priceNote = row.querySelector(".purchase-order-item-price-note");
  if (priceNote)
    priceNote.textContent =
      item && catalogPrice === null ? "Harga belum diatur di Master Barang." : "";
  row.dataset.supplierId = supplier?.id ? String(supplier.id) : "";
  row.dataset.supplierName = supplier?.nama || "";
  row.dataset.supplierAddress =
    supplier?.alamat || supplier?.address || "";
  row.dataset.supplierContact = supplier?.kontak || "";
  renderPurchaseOrderSupplier();
  window.updatePurchaseOrderTotal();
};

window.updatePurchaseOrderTotal = function () {
  const rows = [
    ...document.querySelectorAll(
      "#purchaseOrderItems [data-purchase-order-line]",
    ),
  ];
  rows.forEach((row) => {
    const item = getPurchaseOrderCatalogItem(
      row.querySelector(".purchase-order-item-select")?.value,
    );
    const quantity = Number(
      row.querySelector(".purchase-order-item-quantity")?.value,
    );
    const subtotalLabel = row.querySelector(".purchase-order-item-total");
    const price = getPurchaseOrderRowPrice(row, item);
    if (
      !item ||
      !Number.isFinite(quantity) ||
      quantity <= 0 ||
      !Number.isFinite(price) ||
      price < 0
    ) {
      if (subtotalLabel) subtotalLabel.textContent = "-";
      return;
    }
    const subtotal = quantity * price;
    if (Number.isFinite(subtotal)) {
      if (subtotalLabel)
        subtotalLabel.textContent = formatRupiah(subtotal);
    }
  });
  const totalLabel = document.getElementById("purchaseOrderTotal");
  if (totalLabel) totalLabel.textContent = formatRupiah(calculatePurchaseOrderTotal());
  renderPurchaseOrderBudget();
};

window.refreshPurchaseOrderBudget = renderPurchaseOrderBudget;

function buildPurchaseOrderPrintHtml(order) {
  const settings = getSppHeaderSettings();
  const foundationName = escapeHtml(settings.foundationName || "Nama Yayasan");
  const kitchenName = escapeHtml(settings.kitchenName || "SPPG");
  const kitchenAddress = escapeHtml(settings.kitchenAddress || "");
  const kitchenPhone = escapeHtml(settings.kitchenPhone || "");
  const renderLogo = (source, alt) =>
    typeof source === "string" &&
    (source.startsWith("data:image/") || /^https:\/\//i.test(source))
      ? `<img class="logo" src="${escapeHtml(source)}" alt="${escapeHtml(alt)}">`
      : "";
  const suppliers =
    Array.isArray(order.suppliers) && order.suppliers.length
      ? order.suppliers
      : order.supplier
        ? [order.supplier]
        : [];
  const supplierNames = suppliers
    .map((supplier) => supplier.nama || "Supplier")
    .join(", ");
  const supplierAddress =
    suppliers.length === 1
      ? suppliers[0].alamat || suppliers[0].address || ""
      : "";
  const itemRows = order.items
    .map(
      (item, index) => `
        <tr>
          <td class="center">${index + 1}</td>
          <td>${escapeHtml(item.nama)}</td>
          <td>${escapeHtml(item.supplier?.nama || order.supplier?.nama || "-")}</td>
          <td class="number">${Number(item.jumlah).toLocaleString("id-ID")}</td>
          <td class="center">${escapeHtml(item.satuan || "-")}</td>
          <td class="number">${formatRupiah(item.hargaSatuan)}</td>
          <td class="number">${formatRupiah(item.subtotal)}</td>
        </tr>`,
    )
    .join("");
  const summaryRows = [
    ["Total belanja", formatRupiah(order.totalAmount)],
    ["Pagu menu", order.pagu === null ? "-" : formatRupiah(order.pagu)],
    [
      "Sisa pagu",
      order.sisaPagu === null ? "-" : formatRupiahSigned(order.sisaPagu),
    ],
  ]
    .map(
      ([label, value]) =>
        `<tr><td>${escapeHtml(label)}</td><td class="number"><strong>${escapeHtml(value)}</strong></td></tr>`,
    )
    .join("");
  const menuAkg = order.menuAkg || {};
  const akgPorsiBesar = menuAkg.akgPorsiBesar || menuAkg;
  const akgPorsiKecil = menuAkg.akgPorsiKecil || {};
  const formatAkg = (label, akg) =>
    `<p><strong>AKG Porsi ${label}:</strong> Energi ${escapeHtml(akg.energi ?? "-")} kkal - Protein ${escapeHtml(akg.protein ?? "-")} g - Lemak ${escapeHtml(akg.lemak ?? "-")} g - Karbohidrat ${escapeHtml(akg.karbohidrat ?? "-")} g - Serat ${escapeHtml(akg.serat ?? "-")} g</p>`;
  const leftLogo =
    settings.leftLogoDataUrl || settings.foundationLogoDataUrl || "";
  const rightLogo =
    settings.rightLogoDataUrl || settings.kitchenLogoDataUrl || "";
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(order.number)}</title><style>@page{size:A4;margin:18mm}*{box-sizing:border-box}body{font:12px Arial,sans-serif;color:#111}.kop{display:grid;grid-template-columns:70px 1fr 70px;align-items:center;gap:12px;text-align:center;border-bottom:3px double #111;padding:0 0 10px}.logo{width:62px;height:62px;object-fit:contain}.koptext{min-width:0}.foundation,.kitchen{font-weight:bold;text-transform:uppercase}.foundation{font-size:13px}.kitchen{font-size:14px;margin-top:3px}.address,.contact{font-size:10px}.title{text-align:center;font-size:14px;font-weight:bold;margin:14px 0 3px}.letter-number{text-align:center;margin:0 0 18px;font-size:11px}.meta{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:16px 0}.meta div{line-height:1.6}.akg{margin:12px 0;line-height:1.7}.table-title{margin:16px 0 0;padding:7px;background:#dbe7f8;border:1px solid #111;text-align:center;font-weight:bold}table{width:100%;border-collapse:collapse;font-size:11px}th,td{border:1px solid #222;padding:8px 7px;vertical-align:top}th{background:#e2e8f0;text-align:center}tbody td{font-weight:bold}.number{text-align:right;white-space:nowrap}.center{text-align:center}.summary{width:55%;margin:16px 0 0 auto}.summary td{padding:6px 8px}.note{margin-top:14px;white-space:pre-wrap}.footer{margin-top:20px;font-size:10px;color:#475569}@media print{tr{break-inside:avoid}}</style></head><body><header class="kop">${renderLogo(leftLogo, "Logo yayasan")}<div class="koptext"><div class="foundation">${foundationName}</div><div class="kitchen">${kitchenName}</div>${kitchenAddress ? `<div class="address">${kitchenAddress}</div>` : ""}${kitchenPhone ? `<div class="contact">Telp. ${kitchenPhone}</div>` : ""}</div>${renderLogo(rightLogo, "Logo SPPG")}</header><h1 class="title">SURAT PESANAN (PURCHASE ORDER)</h1><p class="letter-number">Nomor: <strong>${escapeHtml(order.number)}</strong></p><div class="meta"><div><strong>Tanggal PO:</strong> ${escapeHtml(formatDateID(order.date))}<br><strong>Tanggal menu:</strong> ${escapeHtml(formatDateID(order.menuDate))}<br><strong>Menu:</strong> ${escapeHtml(order.menuName)}</div><div><strong>Supplier:</strong> ${escapeHtml(supplierNames || "-")}<br>${escapeHtml(supplierAddress)}</div></div><div class="akg">${formatAkg("Besar", akgPorsiBesar)}${formatAkg("Kecil", akgPorsiKecil)}</div><div class="table-title">RINCIAN BARANG PESANAN</div><table><thead><tr><th style="width:6%">No.</th><th>Nama Barang</th><th style="width:16%">Supplier</th><th style="width:12%">Jumlah</th><th style="width:8%">Satuan</th><th style="width:17%">Harga Satuan</th><th style="width:17%">Subtotal</th></tr></thead><tbody>${itemRows}</tbody></table><table class="summary"><tbody>${summaryRows}</tbody></table>${order.catatan ? `<p class="note"><strong>Catatan:</strong> ${escapeHtml(order.catatan)}</p>` : ""}<p class="footer">Dokumen dibuat dari Menu &amp; PO MBG System.</p><script>window.addEventListener("load",()=>setTimeout(()=>window.print(),200));</script></body></html>`;
}

function wrapCanvasText(context, value, maxWidth) {
  const words = String(value || "-").split(/\s+/);
  const lines = [];
  let line = "";
  words.forEach((word) => {
    let remaining = word;
    while (remaining && context.measureText(remaining).width > maxWidth) {
      let splitAt = 1;
      while (
        splitAt < remaining.length &&
        context.measureText(remaining.slice(0, splitAt + 1)).width <= maxWidth
      ) {
        splitAt += 1;
      }
      if (line) {
        lines.push(line);
        line = "";
      }
      lines.push(remaining.slice(0, splitAt));
      remaining = remaining.slice(splitAt);
    }
    if (!remaining) return;
    const candidate = line ? `${line} ${remaining}` : remaining;
    if (line && context.measureText(candidate).width > maxWidth) {
      lines.push(line);
      line = remaining;
    } else {
      line = candidate;
    }
  });
  if (line) lines.push(line);
  return lines.length ? lines : ["-"];
}

async function buildPurchaseOrderShareImage(order) {
  const width = 1400;
  const margin = 64;
  const contentInset = 28;
  const contentX = margin + contentInset;
  const contentWidth = width - contentX * 2;
  const columns = [
    { title: "No.", width: 52, align: "center" },
    { title: "Bahan Makanan", width: 356, align: "left" },
    { title: "Merek", width: 180, align: "left" },
    { title: "Harga", width: 200, align: "right" },
    { title: "Kebutuhan", width: 200, align: "right" },
    { title: "Keterangan", width: 228, align: "left" },
  ];
  const canvas = document.createElement("canvas");
  canvas.width = width;
  let context = canvas.getContext("2d");
  if (!context) throw new Error("Browser tidak dapat membuat gambar PO.");

  const akg = order.menuAkg || {};
  const akgPorsiBesar = akg.akgPorsiBesar || akg;
  const akgPorsiKecil = akg.akgPorsiKecil || {};
  const settings = getSppHeaderSettings();
  const loadHeaderLogo = (source) => {
    if (typeof source !== "string" || !source.startsWith("data:image/"))
      return Promise.resolve(null);
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Logo kop PO gagal dimuat."));
      image.src = source;
    });
  };
  const [leftLogo, rightLogo] = await Promise.all([
    loadHeaderLogo(
      settings.leftLogoDataUrl || settings.foundationLogoDataUrl || "",
    ),
    loadHeaderLogo(
      settings.rightLogoDataUrl || settings.kitchenLogoDataUrl || "",
    ),
  ]);
  const headerRows = [
    {
      text: String(settings.foundationName || "").trim(),
      font: "bold 24px Arial, sans-serif",
      lineHeight: 34,
    },
    {
      text: String(settings.kitchenName || "SPPG").trim(),
      font: "bold 30px Arial, sans-serif",
      lineHeight: 40,
    },
    {
      text: String(settings.kitchenAddress || "").trim(),
      font: "19px Arial, sans-serif",
      lineHeight: 27,
    },
    {
      text: settings.kitchenPhone
        ? `Telp. ${String(settings.kitchenPhone).trim()}`
        : "",
      font: "19px Arial, sans-serif",
      lineHeight: 27,
    },
  ]
    .filter((row) => row.text)
    .flatMap((row) => {
      context.font = row.font;
      return wrapCanvasText(context, row.text, contentWidth - 280).map(
        (text) => ({ ...row, text }),
      );
    });
  const headerHeight = Math.max(
    180,
    headerRows.reduce((height, row) => height + row.lineHeight, 0) + 52,
  );
  const metaRows = [
    [
      { label: "NOMOR PO", value: order.number || "-" },
      { label: "TANGGAL PO", value: formatDateID(order.date) },
    ],
    [
      {
        label: "PORSI BESAR",
        value: Number(akg.porsiBesar || 0).toLocaleString("id-ID"),
      },
      {
        label: "PORSI KECIL",
        value: Number(akg.porsiKecil || 0).toLocaleString("id-ID"),
      },
    ],
  ];
  const akgDetails = [
    {
      title: "AKG PORSI BESAR",
      text: `Energi ${akgPorsiBesar.energi ?? "-"} kkal - Protein ${akgPorsiBesar.protein ?? "-"} g - Lemak ${akgPorsiBesar.lemak ?? "-"} g - Karbohidrat ${akgPorsiBesar.karbohidrat ?? "-"} g - Serat ${akgPorsiBesar.serat ?? "-"} g`,
    },
    {
      title: "AKG PORSI KECIL",
      text: `Energi ${akgPorsiKecil.energi ?? "-"} kkal - Protein ${akgPorsiKecil.protein ?? "-"} g - Lemak ${akgPorsiKecil.lemak ?? "-"} g - Karbohidrat ${akgPorsiKecil.karbohidrat ?? "-"} g - Serat ${akgPorsiKecil.serat ?? "-"} g`,
    },
  ];
  const detailsPadding = 20;
  const detailsGap = 14;
  const detailsColumnWidth =
    (contentWidth - detailsPadding * 2 - detailsGap) / 2;
  const detailsFieldHeight = 70;
  const akgTextLines = akgDetails.map((detail) => {
    context.font = "16px Arial, sans-serif";
    return wrapCanvasText(context, detail.text, detailsColumnWidth - 28);
  });
  const akgCardHeight = Math.max(
    98,
    52 + Math.max(...akgTextLines.map((lines) => lines.length)) * 22,
  );
  const detailsCardHeight =
    detailsPadding * 2 +
    detailsFieldHeight * 2 +
    detailsGap * 2 +
    akgCardHeight;
  const supplierGroupsByKey = new Map();
  order.items.forEach((item, index) => {
    const supplierName = String(item.supplier?.nama || "Supplier").trim();
    const key = String(item.supplier?.id || supplierName).toLocaleLowerCase(
      "id-ID",
    );
    if (!supplierGroupsByKey.has(key))
      supplierGroupsByKey.set(key, { name: supplierName, items: [] });
    supplierGroupsByKey.get(key).items.push({ item, index });
  });
  const supplierGroups = [...supplierGroupsByKey.values()];
  context.font = "bold 20px Arial, sans-serif";
  supplierGroups.forEach((group) => {
    group.rows = group.items.map(({ item, index }) => {
      const values = [
        String(index + 1),
        item.nama || "-",
        item.merek || item.merk || item.brand || "",
        formatRupiah(item.hargaSatuan),
        Number(item.jumlah || 0).toLocaleString("id-ID"),
        item.keterangan || item.catatan || item.satuan || "-",
      ];
      const cells = values.map((value, cellIndex) =>
        wrapCanvasText(
          context,
          value,
          columns[cellIndex].width - (cellIndex === 0 ? 20 : 36),
        ),
      );
      return {
        cells,
        height: Math.max(76, ...cells.map((lines) => lines.length * 30 + 28)),
      };
    });
  });
  const titleHeight = headerHeight + 105;
  const dateBannerHeight = 46;
  const menuBannerHeight = 48;
  const bannerSpacing = 24;
  const detailsHeight = detailsCardHeight + 26;
  const tableTop =
    margin +
    titleHeight +
    dateBannerHeight +
    menuBannerHeight +
    bannerSpacing +
    detailsHeight;
  const tableHeaderHeight = 62;
  const supplierHeaderHeight = 56;
  const rowsHeight = supplierGroups.reduce(
    (sum, group) =>
      sum +
      supplierHeaderHeight +
      group.rows.reduce((rowSum, row) => rowSum + row.height, 0),
    0,
  );
  const noteLines = order.catatan
    ? wrapCanvasText(context, `Catatan: ${order.catatan}`, contentWidth)
    : [];
  const footerHeight = 80 + noteLines.length * 30;
  canvas.height =
    tableTop + tableHeaderHeight + rowsHeight + footerHeight + margin;
  context = canvas.getContext("2d");
  if (!context) throw new Error("Browser tidak dapat menggambar gambar PO.");

  context.fillStyle = "#f1f5f9";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#ffffff";
  context.fillRect(
    margin,
    margin,
    width - margin * 2,
    canvas.height - margin * 2,
  );

  const logoSize = 112;
  const headerTextWidth = contentWidth - (leftLogo ? logoSize + 24 : 0) - (rightLogo ? logoSize + 24 : 0);
  const headerTextX = contentX + (leftLogo ? logoSize + 24 : 0);
  const drawHeaderLogo = (image, x) => {
    if (!image) return;
    const scale = Math.min(logoSize / image.width, logoSize / image.height);
    const logoWidth = image.width * scale;
    const logoHeight = image.height * scale;
    context.drawImage(
      image,
      x + (logoSize - logoWidth) / 2,
      margin + (headerHeight - logoHeight) / 2,
      logoWidth,
      logoHeight,
    );
  };
  drawHeaderLogo(leftLogo, contentX);
  drawHeaderLogo(
    rightLogo,
    contentX + contentWidth - (rightLogo ? logoSize : 0),
  );
  let headerTextY =
    margin + (headerHeight - headerRows.reduce((sum, row) => sum + row.lineHeight, 0)) / 2;
  context.textAlign = "center";
  headerRows.forEach((row) => {
    context.font = row.font;
    context.fillStyle = "#0f172a";
    context.fillText(
      row.text,
      headerTextX + headerTextWidth / 2,
      headerTextY + row.lineHeight - 6,
      headerTextWidth,
    );
    headerTextY += row.lineHeight;
  });
  const headerRuleY = margin + headerHeight;
  context.strokeStyle = "#0f172a";
  context.lineWidth = 3;
  context.beginPath();
  context.moveTo(contentX, headerRuleY);
  context.lineTo(contentX + contentWidth, headerRuleY);
  context.stroke();
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(contentX, headerRuleY + 7);
  context.lineTo(contentX + contentWidth, headerRuleY + 7);
  context.stroke();
  context.fillStyle = "#0f172a";
  context.font = "bold 30px Arial, sans-serif";
  context.textAlign = "center";
  context.fillText(
    "SURAT PESANAN (PURCHASE ORDER)",
    contentX + contentWidth / 2,
    headerRuleY + 56,
  );

  let y = margin + titleHeight;
  const dateBanner =
    `TANGGAL MENU: ${formatDateID(order.menuDate)}`.toLocaleUpperCase("id-ID");
  context.fillStyle = "#f58231";
  context.fillRect(contentX, y, contentWidth, dateBannerHeight);
  context.font = "bold 22px Arial, sans-serif";
  context.fillStyle = "#111827";
  context.textAlign = "center";
  context.fillText(
    dateBanner,
    contentX + contentWidth / 2,
    y + 31,
    contentWidth - 24,
  );
  y += dateBannerHeight;
  context.fillStyle = "#fbd0ac";
  context.fillRect(contentX, y, contentWidth, menuBannerHeight);
  context.font = "italic bold 22px Arial, sans-serif";
  context.fillStyle = "#111827";
  context.fillText(
    order.menuName || "-",
    contentX + contentWidth / 2,
    y + 32,
    contentWidth - 24,
  );
  y += menuBannerHeight + bannerSpacing;
  context.fillStyle = "#f8fafc";
  context.fillRect(contentX, y, contentWidth, detailsCardHeight);
  context.strokeStyle = "#cbd5e1";
  context.lineWidth = 1.5;
  context.strokeRect(contentX, y, contentWidth, detailsCardHeight);
  const detailsColumnX = [
    contentX + detailsPadding,
    contentX + detailsPadding + detailsColumnWidth + detailsGap,
  ];
  let detailsRowY = y + detailsPadding;
  metaRows.forEach((row) => {
    row.forEach((field, columnIndex) => {
      const fieldX = detailsColumnX[columnIndex];
      context.fillStyle = "#ffffff";
      context.fillRect(
        fieldX,
        detailsRowY,
        detailsColumnWidth,
        detailsFieldHeight,
      );
      context.strokeStyle = "#e2e8f0";
      context.lineWidth = 1;
      context.strokeRect(
        fieldX,
        detailsRowY,
        detailsColumnWidth,
        detailsFieldHeight,
      );
      context.textAlign = "left";
      context.fillStyle = "#64748b";
      context.font = "bold 14px Arial, sans-serif";
      context.fillText(field.label, fieldX + 14, detailsRowY + 25);
      context.fillStyle = "#0f172a";
      context.font = "bold 19px Arial, sans-serif";
      context.fillText(
        String(field.value),
        fieldX + 14,
        detailsRowY + 52,
        detailsColumnWidth - 28,
      );
    });
    detailsRowY += detailsFieldHeight + detailsGap;
  });
  akgDetails.forEach((detail, index) => {
    const cardX = detailsColumnX[index];
    context.fillStyle = index === 0 ? "#fff7ed" : "#eff6ff";
    context.fillRect(cardX, detailsRowY, detailsColumnWidth, akgCardHeight);
    context.strokeStyle = "#cbd5e1";
    context.lineWidth = 1;
    context.strokeRect(cardX, detailsRowY, detailsColumnWidth, akgCardHeight);
    context.textAlign = "left";
    context.fillStyle = "#334155";
    context.font = "bold 15px Arial, sans-serif";
    context.fillText(detail.title, cardX + 14, detailsRowY + 25);
    context.font = "16px Arial, sans-serif";
    context.fillStyle = "#334155";
    akgTextLines[index].forEach((line, lineIndex) => {
      context.fillText(line, cardX + 14, detailsRowY + 51 + lineIndex * 22);
    });
  });
  y += detailsCardHeight + 26;

  const columnX = [contentX];
  columns.forEach((column) => columnX.push(columnX[columnX.length - 1] + column.width));
  context.fillStyle = "#f58231";
  context.fillRect(contentX, y, contentWidth, tableHeaderHeight);
  context.font = "bold 20px Arial, sans-serif";
  context.fillStyle = "#111827";
  columns.forEach((column, index) => {
    context.textAlign =
      column.align === "right"
        ? "right"
        : column.align === "center"
          ? "center"
          : "left";
    const padding = column.align === "right" ? 18 : column.align === "center" ? 0 : 18;
    const x = column.align === "center"
      ? columnX[index] + column.width / 2
      : column.align === "right"
        ? columnX[index] + column.width - padding
        : columnX[index] + padding;
    context.fillText(column.title.toLocaleUpperCase("id-ID"), x, y + 38);
  });
  context.strokeStyle = "#111827";
  context.lineWidth = 2;
  context.strokeRect(contentX, y, contentWidth, tableHeaderHeight);
  for (let index = 1; index < columnX.length - 1; index += 1) {
    context.beginPath();
    context.moveTo(columnX[index], y);
    context.lineTo(columnX[index], y + tableHeaderHeight);
    context.stroke();
  }

  y += tableHeaderHeight;
  const supplierBandColors = ["#fbd0ac", "#cfe4f8", "#dcebd1"];
  supplierGroups.forEach((group, groupIndex) => {
    context.fillStyle =
      supplierBandColors[groupIndex % supplierBandColors.length];
    context.fillRect(contentX, y, contentWidth, supplierHeaderHeight);
    context.strokeStyle = "#111827";
    context.lineWidth = 1.5;
    context.strokeRect(contentX, y, contentWidth, supplierHeaderHeight);
    context.font = "bold 20px Arial, sans-serif";
    context.fillStyle = "#111827";
    context.textAlign = "left";
    context.fillText(
      `SUPPLIER ${group.name.toLocaleUpperCase("id-ID")}`,
      contentX + 18,
      y + 36,
      contentWidth - 28,
    );
    y += supplierHeaderHeight;

    group.rows.forEach((layout, rowIndex) => {
      const rowHeight = layout.height;
      context.fillStyle = rowIndex % 2 === 0 ? "#ffffff" : "#f8fafc";
      context.fillRect(contentX, y, contentWidth, rowHeight);
      context.font = "bold 20px Arial, sans-serif";
      context.fillStyle = "#111827";
      layout.cells.forEach((lines, cellIndex) => {
        const column = columns[cellIndex];
        context.textAlign =
          column.align === "right"
            ? "right"
            : column.align === "center"
              ? "center"
              : "left";
        const padding =
          column.align === "right" ? 18 : column.align === "center" ? 0 : 18;
        const x =
          column.align === "center"
            ? columnX[cellIndex] + column.width / 2
            : column.align === "right"
              ? columnX[cellIndex] + column.width - padding
              : columnX[cellIndex] + padding;
        lines.forEach((line, lineIndex) => {
          context.fillText(line, x, y + 40 + lineIndex * 30);
        });
      });
      context.strokeStyle = "#111827";
      context.lineWidth = 1;
      context.strokeRect(contentX, y, contentWidth, rowHeight);
      for (let index = 1; index < columnX.length - 1; index += 1) {
        context.beginPath();
        context.moveTo(columnX[index], y);
        context.lineTo(columnX[index], y + rowHeight);
        context.stroke();
      }
      y += rowHeight;
    });
  });

  y += 28;
  context.textAlign = "left";
  context.fillStyle = "#334155";
  context.font = "22px Arial, sans-serif";
  noteLines.forEach((line) => {
    context.fillText(line, contentX + 8, y);
    y += 30;
  });
  context.font = "16px Arial, sans-serif";
  context.fillStyle = "#64748b";
  context.fillText(
    "Dibuat melalui Menu & PO MBG System",
    contentX,
    canvas.height - 24,
  );

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Gambar PO gagal dibuat."));
    }, "image/png");
  });
}

function showPurchaseOrderShareModal(order, imageBlob) {
  const modal = document.getElementById("purchaseOrderShareModal");
  const preview = document.getElementById("purchaseOrderSharePreview");
  if (!modal || !preview) {
    throw new Error("Pratinjau gambar PO tidak tersedia.");
  }
  if (purchaseOrderShareObjectUrl) {
    URL.revokeObjectURL(purchaseOrderShareObjectUrl);
  }
  purchaseOrderShareBlob = imageBlob;
  purchaseOrderShareOrder = order;
  purchaseOrderShareFilename = `PO-${String(order.number || "pesanan").replace(/[^a-z0-9_-]/gi, "-")}.png`;
  purchaseOrderShareObjectUrl = URL.createObjectURL(imageBlob);
  preview.src = purchaseOrderShareObjectUrl;
  modal.classList.remove("hidden");
  modal.classList.add("flex");
}

window.closePurchaseOrderShareModal = function () {
  const modal = document.getElementById("purchaseOrderShareModal");
  const preview = document.getElementById("purchaseOrderSharePreview");
  modal?.classList.add("hidden");
  modal?.classList.remove("flex");
  if (preview) preview.removeAttribute("src");
  if (purchaseOrderShareObjectUrl) {
    URL.revokeObjectURL(purchaseOrderShareObjectUrl);
    purchaseOrderShareObjectUrl = "";
  }
  purchaseOrderShareBlob = null;
  purchaseOrderShareOrder = null;
};

window.downloadPurchaseOrderImage = function () {
  if (!purchaseOrderShareBlob) {
    return showToast("Gambar PO belum tersedia untuk diunduh.", "error");
  }
  const downloadUrl = URL.createObjectURL(purchaseOrderShareBlob);
  const link = document.createElement("a");
  link.href = downloadUrl;
  link.download = purchaseOrderShareFilename || "purchase-order.png";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
};

window.sharePurchaseOrderImage = async function () {
  if (!purchaseOrderShareBlob || !purchaseOrderShareOrder) {
    return showToast("Gambar PO belum tersedia untuk dibagikan.", "error");
  }
  let file = null;
  if (typeof File === "function") {
    try {
      file = new File([purchaseOrderShareBlob], purchaseOrderShareFilename, {
        type: "image/png",
      });
    } catch (error) {
      console.error("Browser gagal menyiapkan file gambar PO:", error);
    }
  }
  const akg = purchaseOrderShareOrder.menuAkg || {};
  const text = [
    `PO ${purchaseOrderShareOrder.number}`,
    `Menu: ${purchaseOrderShareOrder.menuName || "-"}`,
    `Porsi besar: ${Number(akg.porsiBesar || 0).toLocaleString("id-ID")} | Porsi kecil: ${Number(akg.porsiKecil || 0).toLocaleString("id-ID")}`,
    `Total: ${formatRupiah(purchaseOrderShareOrder.totalAmount)}`,
  ].join("\n");

  let supportsFileShare = false;
  try {
    supportsFileShare =
      Boolean(file) &&
      typeof navigator.share === "function" &&
      typeof navigator.canShare === "function" &&
      navigator.canShare({ files: [file] });
  } catch (error) {
    console.error("Browser gagal memeriksa dukungan berbagi gambar:", error);
  }
  if (supportsFileShare) {
    try {
      await navigator.share({ files: [file], title: `PO ${purchaseOrderShareOrder.number}`, text });
      window.closePurchaseOrderShareModal();
      return;
    } catch (error) {
      if (error?.name === "AbortError") return;
      console.error("Gagal membagikan gambar PO:", error);
    }
  }

  const phone =
    purchaseOrderShareOrder.suppliers?.length === 1
      ? purchaseOrderShareOrder.suppliers[0].kontak
      : "";
  const whatsappWindow = window.open(getWhatsAppUrl(text, phone), "_blank");
  window.downloadPurchaseOrderImage();
  if (!whatsappWindow) {
    showToast(
      "Gambar PO diunduh. Pop-up WhatsApp diblokir; buka WhatsApp dan lampirkan gambar tersebut.",
      "error",
    );
    return;
  }
  showToast(
    "Gambar PO diunduh. Lampirkan gambar tersebut di WhatsApp sebelum mengirim.",
    "success",
  );
};

window.createPurchaseOrder = async function (event) {
  event.preventDefault();
  const role = window.appState.access?.role;
  if (
    ![
      USER_ROLES.SUPER_ADMIN,
      USER_ROLES.LOGISTICS,
      USER_ROLES.ASLAP,
      USER_ROLES.NUTRITIONIST,
    ].includes(role)
  ) {
    return showToast("Role Anda tidak dapat membuat Purchase Order", "error");
  }
  const date = document.getElementById("purchaseOrderDate").value;
  const requestedMenuId = document.getElementById("purchaseOrderMenuId").value;
  const requestedOrderId = document.getElementById("purchaseOrderId").value;
  if (requestedOrderId && !window.appState.purchaseOrdersLoaded)
    return showToast("Data PO masih dimuat. Coba kembali sebentar lagi.", "info");
  const existingOrder = requestedOrderId
    ? (window.appState.purchaseOrders || []).find(
        (order) => String(order.id) === String(requestedOrderId),
      )
    : null;
  if (requestedOrderId && !existingOrder)
    return showToast(
      "PO yang akan diedit tidak ditemukan. Muat ulang halaman lalu coba kembali.",
      "error",
    );
  if (
    existingOrder &&
    String(existingOrder.menuId || "") !== String(requestedMenuId || "")
  )
    return showToast("PO tidak lagi terhubung dengan menu ini. Muat ulang halaman.", "error");
  const menuDate = document.getElementById("purchaseOrderMenuDate").value;
  const menuName = document.getElementById("purchaseOrderMenuName").value.trim();
  if (!date || !menuDate || !menuName)
    return showToast("Tanggal PO, tanggal menu, dan nama menu wajib diisi.", "error");
  const menuPM = getMenuPMSnapshot(menuDate);
  if (!menuPM.record) {
    updatePurchaseOrderPMValues();
    return showToast(
      menuPM.message || "Data PM tidak tersedia untuk tanggal menu ini.",
      menuPM.loading ? "info" : "error",
    );
  }
  const akgPorsiBesar = readPurchaseOrderAkg("besar");
  const akgPorsiKecil = readPurchaseOrderAkg("kecil");
  if (!akgPorsiBesar || !akgPorsiKecil) {
    return showToast(
      "Lengkapi nilai AKG dan pastikan persentase gizi berupa angka nol atau lebih.",
      "error",
    );
  }
  if (
    purchaseOrderPortionPhotos.besar.processing ||
    purchaseOrderPortionPhotos.kecil.processing
  ) {
    return showToast("Tunggu sampai foto porsi selesai diproses.", "info");
  }
  const rows = [
    ...document.querySelectorAll(
      "#purchaseOrderItems [data-purchase-order-line]",
    ),
  ];
  const items = rows.map((row) => {
    const itemId =
      row.querySelector(".purchase-order-item-select")?.value || "";
    const item = getPurchaseOrderCatalogItem(itemId);
    const quantity = Number(
      row.querySelector(".purchase-order-item-quantity")?.value,
    );
    const supplier = getPurchaseOrderRowSupplier(row, item);
    const price = getPurchaseOrderRowPrice(row, item);
    const tipe = row.querySelector(".purchase-order-item-type")?.value || "";
    return {
      row,
      item,
      supplier,
      jumlah: quantity,
      hargaSatuan: price,
      tipe,
      subtotal: quantity * price,
      existingBarangId: row.dataset.existingBarangId || "",
    };
  });
  if (
    !items.length ||
    items.some(
      (item) =>
        !item.item ||
        !item.supplier?.nama ||
        !Number.isFinite(item.jumlah) ||
        item.jumlah <= 0 ||
        !Number.isFinite(item.hargaSatuan) ||
        item.hargaSatuan < 0 ||
        !Number.isFinite(item.subtotal) ||
        !["Utama", "Tambahan"].includes(item.tipe),
    )
  )
    return showToast(
      "Pastikan barang memiliki supplier default dan harga di Master Barang, serta jumlah PO valid.",
      "error",
    );
  if (new Set(items.map((item) => String(item.item.id))).size !== items.length)
    return showToast(
      "Barang yang sama cukup ditambahkan satu kali dalam satu PO.",
      "error",
    );

  const existingMenu = window.appState.menus.find(
    (menu) => String(menu.id) === String(requestedMenuId),
  );
  if (requestedMenuId && !existingMenu)
    return showToast("Menu yang dipilih tidak lagi tersedia. Muat ulang halaman.", "error");

  const menuRef = requestedMenuId
    ? doc(db, "menus", requestedMenuId)
    : doc(collection(db, "menus"));
  const menuId = menuRef.id;
  const largePhotoState = purchaseOrderPortionPhotos.besar;
  const smallPhotoState = purchaseOrderPortionPhotos.kecil;
  const largePhoto = largePhotoState.removed
    ? ""
    : largePhotoState.dataUrl || existingMenu?.fotoPorsiBesar || existingMenu?.fotoMenu || "";
  const smallPhoto = smallPhotoState.removed
    ? ""
    : smallPhotoState.dataUrl || existingMenu?.fotoPorsiKecil || "";
  const menuData = {
    tanggal: menuDate,
    namaMenu: menuName,
    porsiBesar: Number(menuPM.record.porsiBesar || 0),
    porsiKecil: Number(menuPM.record.porsiKecil || 0),
    akgPorsiBesar,
    akgPorsiKecil,
    fotoPorsiBesar: largePhoto,
    fotoPorsiBesarSizeBytes: largePhotoState.removed
      ? 0
      : largePhotoState.sizeBytes || existingMenu?.fotoPorsiBesarSizeBytes || existingMenu?.fotoMenuSizeBytes || 0,
    fotoPorsiBesarDriveFileId: largePhotoState.removed ? "" : existingMenu?.fotoPorsiBesarDriveFileId || "",
    fotoPorsiBesarDriveUrl: largePhotoState.removed ? "" : existingMenu?.fotoPorsiBesarDriveUrl || "",
    fotoPorsiBesarDriveFolderId: largePhotoState.removed ? "" : existingMenu?.fotoPorsiBesarDriveFolderId || "",
    fotoPorsiBesarDriveMimeType: largePhotoState.removed ? "" : existingMenu?.fotoPorsiBesarDriveMimeType || "",
    fotoPorsiKecil: smallPhoto,
    fotoPorsiKecilSizeBytes: smallPhotoState.removed
      ? 0
      : smallPhotoState.sizeBytes || existingMenu?.fotoPorsiKecilSizeBytes || 0,
    fotoPorsiKecilDriveFileId: smallPhotoState.removed ? "" : existingMenu?.fotoPorsiKecilDriveFileId || "",
    fotoPorsiKecilDriveUrl: smallPhotoState.removed ? "" : existingMenu?.fotoPorsiKecilDriveUrl || "",
    fotoPorsiKecilDriveFolderId: smallPhotoState.removed ? "" : existingMenu?.fotoPorsiKecilDriveFolderId || "",
    fotoPorsiKecilDriveMimeType: smallPhotoState.removed ? "" : existingMenu?.fotoPorsiKecilDriveMimeType || "",
    fotoMenu: "",
    fotoMenuSizeBytes: 0,
    energi: akgPorsiBesar.energi,
    protein: akgPorsiBesar.protein,
    lemak: akgPorsiBesar.lemak,
    karbohidrat: akgPorsiBesar.karbohidrat,
    serat: akgPorsiBesar.serat,
    updatedAt: new Date().toISOString(),
    updatedBy: window.appState.user?.uid || "",
    ...(!existingMenu
      ? {
          createdAt: new Date().toISOString(),
          createdBy: window.appState.user?.uid || "",
        }
      : {}),
  };

  const supplierById = new Map();
  items.forEach(({ supplier }) => {
    const id = String(supplier.id);
    if (!supplierById.has(id)) supplierById.set(id, supplier);
  });
  const suppliers = [...supplierById.values()].map((supplier) => ({
    id: String(supplier.id),
    nama: String(supplier.nama || ""),
    alamat: String(supplier.alamat || supplier.address || ""),
    kontak: String(supplier.kontak || ""),
  }));
  const primarySupplier =
    suppliers.length === 1
      ? suppliers[0]
      : { id: "", nama: "Beberapa Supplier", alamat: "", kontak: "" };

  const orderRef = existingOrder
    ? doc(db, "purchase_orders", existingOrder.id)
    : doc(collection(db, "purchase_orders"));
  const number =
    existingOrder?.number ||
    `PO-${date.replace(/-/g, "")}-${orderRef.id.slice(-6).toUpperCase()}`;
  const existingOrderItems = Array.isArray(existingOrder?.items)
    ? existingOrder.items
    : [];
  const matchedItems = [];
  const usedExistingItems = new Set();
  items.forEach((entry) => {
    const sameMasterItem = (savedItem) =>
      savedItem.masterItemId
        ? String(savedItem.masterItemId) === String(entry.item.id)
        : String(savedItem.nama || "").trim().toLocaleLowerCase("id-ID") ===
            String(entry.item.nama || "").trim().toLocaleLowerCase("id-ID") &&
          String(savedItem.satuan || "") === String(entry.item.satuan || "");
    const existingLine =
      existingOrderItems.find(
        (savedItem) =>
          !usedExistingItems.has(savedItem) &&
          entry.existingBarangId &&
          String(savedItem.barangId || "") === entry.existingBarangId &&
          sameMasterItem(savedItem),
      ) ||
      existingOrderItems.find(
        (savedItem) =>
          !usedExistingItems.has(savedItem) && sameMasterItem(savedItem),
      ) ||
      null;
    if (existingLine) usedExistingItems.add(existingLine);
    matchedItems.push({ ...entry, existingLine });
  });
  const removedOrderItems = existingOrderItems.filter(
    (savedItem) => !usedExistingItems.has(savedItem),
  );
  const goodsRefs = matchedItems.map((entry) =>
    entry.existingLine?.barangId
      ? doc(db, "mbg_items", String(entry.existingLine.barangId))
      : doc(collection(db, "mbg_items")),
  );
  const normalizedItems = matchedItems.map(
    (
      {
        item,
        supplier,
        jumlah,
        hargaSatuan,
        tipe,
        subtotal,
        existingLine,
      },
      index,
    ) => ({
      barangId: goodsRefs[index].id,
      masterItemId: String(item.id),
      nama: String(existingLine?.nama || item.nama || "Barang"),
      merek: String(
        existingLine?.merek ??
          item.merek ??
          item.merk ??
          item.brand ??
          "",
      ),
      satuan: String(existingLine?.satuan ?? item.satuan ?? ""),
      supplier: {
        id: String(supplier.id),
        nama: String(supplier.nama || ""),
        alamat: String(supplier.alamat || supplier.address || ""),
        kontak: String(supplier.kontak || ""),
      },
      jumlah,
      hargaSatuan,
      tipe,
      subtotal,
    }),
  );
  const menuAkg = {
    porsiBesar: menuData.porsiBesar,
    porsiKecil: menuData.porsiKecil,
    akgPorsiBesar,
    akgPorsiKecil,
  };
  const pagu = Number(menuPM.record.totalPagu || 0);
  menuData.totalPagu = pagu;
  const totalAmount = normalizedItems.reduce(
    (sum, item) => sum + item.subtotal,
    0,
  );
  const order = {
    number,
    date,
    menuDate,
    menuId,
    menuName,
    menuAkg,
    supplier: primarySupplier,
    suppliers,
    items: normalizedItems,
    pagu,
    totalAmount,
    sisaPagu: pagu === null ? null : pagu - totalAmount,
    catatan: document.getElementById("purchaseOrderNote").value.trim(),
    status: existingOrder?.status || "created",
    ...(existingOrder
      ? {
          updatedAt: new Date().toISOString(),
          updatedBy: window.appState.user?.uid || "",
        }
      : {
          createdAt: new Date().toISOString(),
          createdBy: window.appState.user?.uid || "",
        }),
  };
  const action =
    event.submitter?.dataset.action === "whatsapp"
      ? "whatsapp"
      : existingOrder
        ? "update"
        : "print";
  const button =
    event.submitter || document.getElementById("createPurchaseOrderBtn");
  const otherSubmitButtons = [
    ...document.querySelectorAll("#purchaseOrderForm button[type='submit']"),
  ].filter((submitButton) => submitButton !== button);
  const outputWindow = action === "print" ? window.open("", "_blank") : null;
  setButtonLoading(
    button,
    true,
    existingOrder ? "Memperbarui..." : "Menyimpan...",
  );
  otherSubmitButtons.forEach((submitButton) => {
    submitButton.disabled = true;
  });
  try {
    const newPortionPhotos = [
      { key: "fotoPorsiBesar", portion: "Besar" },
      { key: "fotoPorsiKecil", portion: "Kecil" },
    ].filter(({ key }) => String(menuData[key] || "").startsWith("data:image/"));
    if (newPortionPhotos.length) {
      showToast("Mengunggah foto porsi ke Google Drive...", "info");
      const accessToken = await authorizeGoogleDrive();
      await verifySppDriveFolder(accessToken, MENU_PORTION_DRIVE_FOLDER_ID);
      for (const { key, portion } of newPortionPhotos) {
        const uploaded = await saveMenuPortionPhotoToDrive(
          menuData[key], "", accessToken, menuName, menuDate, portion,
        );
        if (!uploaded) continue;
        menuData[key] = uploaded.imageUrl;
        menuData[`${key}SizeBytes`] = uploaded.size;
        menuData[`${key}DriveFileId`] = uploaded.driveFileId;
        menuData[`${key}DriveUrl`] = uploaded.driveUrl;
        menuData[`${key}DriveFolderId`] = uploaded.driveFolderId;
        menuData[`${key}DriveMimeType`] = uploaded.mimeType;
      }
    }
    const referencedGoodsIds = [
      ...new Set(
        [
          ...matchedItems.map((entry) => entry.existingLine?.barangId),
          ...removedOrderItems.map((item) => item.barangId),
        ].filter(Boolean),
      ),
    ];
    const hasOperationalHistory = (record) =>
      Boolean(
        record &&
          (record.statusAdmin === "ACC" ||
            record.statusSuperAdmin === "ACC" ||
            Number(record.datang || 0) > 0 ||
            (Array.isArray(record.arrivalHistory) &&
              record.arrivalHistory.length > 0) ||
            (Array.isArray(record.stockHistory) &&
              record.stockHistory.length > 0)),
      );
    const queueWrites = (writer, goodsById) => {
      const changedProtectedItem = matchedItems.find((entry) => {
        if (!entry.existingLine?.barangId) return false;
        const currentRecord = goodsById.get(
          String(entry.existingLine.barangId),
        );
        if (!hasOperationalHistory(currentRecord)) return false;
        const savedItem = entry.existingLine;
        const savedSupplier = savedItem.supplier || {};
        return (
          Number(savedItem.jumlah) !== entry.jumlah ||
          Number(savedItem.hargaSatuan) !== entry.hargaSatuan ||
          String(savedItem.tipe || "") !== entry.tipe ||
          String(savedItem.supplier?.id || "") !== String(entry.supplier.id || "") ||
          String(savedSupplier.nama || "") !== String(entry.supplier.nama || "") ||
          String(existingOrder.menuDate || "") !== String(menuDate)
        );
      });
      const removedProtectedItem = removedOrderItems.find((savedItem) =>
        savedItem.barangId
          ? hasOperationalHistory(
              goodsById.get(String(savedItem.barangId)),
            )
          : false,
      );
      if (changedProtectedItem || removedProtectedItem) {
        const error = new Error(
          "PO tidak dapat mengubah atau menghapus barang yang sudah disetujui, diterima, atau memiliki riwayat stok. Pertahankan barang tersebut lalu simpan perubahan lainnya.",
        );
        error.code = "po-items-protected";
        throw error;
      }

      writer.set(menuRef, menuData, { merge: true });
      if (existingOrder) writer.set(orderRef, order, { merge: true });
      else writer.set(orderRef, order);
      matchedItems.forEach(
        ({ item, jumlah, hargaSatuan, tipe, existingLine }, index) => {
          const goodsRef = goodsRefs[index];
          const previousGoods = goodsById.get(goodsRef.id);
          const goodsData = {
            id: goodsRef.id,
            nama: String(existingLine?.nama || item.nama || "Barang"),
            masterItemId: String(item.id),
            kategoriBarang: "bahan_baku",
            tanggal: menuDate,
            tipe,
            harga: hargaSatuan,
            kebutuhan: jumlah,
            satuan: String(existingLine?.satuan ?? item.satuan ?? ""),
            purchaseOrderId: orderRef.id,
            purchaseOrderNumber: number,
            updatedAt: new Date().toISOString(),
          };
          if (!previousGoods) {
            Object.assign(goodsData, {
              datang: 0,
              stockHistory: [],
              arrivalHistory: [],
              statusAdmin: "Pending",
              statusSuperAdmin: "Pending",
              img: "",
              createdAt: new Date().toISOString(),
            });
          }
          writer.set(goodsRef, goodsData, { merge: true });
        },
      );
      removedOrderItems.forEach((savedItem) => {
        if (savedItem.barangId)
          writer.delete(doc(db, "mbg_items", String(savedItem.barangId)));
      });
    };

    if (existingOrder) {
      await runTransaction(db, async (transaction) => {
        const snapshots = await Promise.all([
          transaction.get(orderRef),
          ...referencedGoodsIds.map((goodsId) =>
            transaction.get(doc(db, "mbg_items", String(goodsId))),
          ),
        ]);
        const orderSnapshot = snapshots[0];
        if (!orderSnapshot.exists()) {
          const error = new Error(
            "PO ini sudah dihapus. Muat ulang halaman sebelum mengedit.",
          );
          error.code = "po-changed";
          throw error;
        }
        const currentOrder = orderSnapshot.data();
        const sameStoredValue = (left, right) =>
          typeof left?.toMillis === "function" &&
          typeof right?.toMillis === "function"
            ? left.toMillis() === right.toMillis()
            : left === right;
        if (
          currentOrder.number !== existingOrder.number ||
          currentOrder.menuId !== existingOrder.menuId ||
          !sameStoredValue(currentOrder.createdAt, existingOrder.createdAt) ||
          currentOrder.createdBy !== existingOrder.createdBy ||
          !sameStoredValue(currentOrder.updatedAt, existingOrder.updatedAt)
        ) {
          const error = new Error(
            "PO berubah sejak formulir dibuka. Muat ulang halaman sebelum menyimpan kembali.",
          );
          error.code = "po-changed";
          throw error;
        }
        const goodsById = new Map(
          referencedGoodsIds.map((goodsId, index) => [
            String(goodsId),
            snapshots[index + 1].exists()
              ? snapshots[index + 1].data()
              : null,
          ]),
        );
        queueWrites(transaction, goodsById);
      });
      await writeDashboardAudit("purchase_orders", orderRef.id, "ubah", existingOrder, order);
    } else {
      const batch = writeBatch(db);
      queueWrites(batch, new Map());
      await batch.commit();
      await writeDashboardAudit("purchase_orders", orderRef.id, "tambah", {}, order);
    }
    window.closePurchaseOrderModal();
    showToast(
      existingOrder
        ? `Menu dan PO ${number} berhasil diperbarui.`
        : `Menu dan PO ${number} berhasil disimpan; ${items.length} barang ditambahkan ke Kelola Barang.`,
      "success",
    );
    if (action === "whatsapp") {
      try {
        const imageBlob = await buildPurchaseOrderShareImage(order);
        showPurchaseOrderShareModal(order, imageBlob);
      } catch (imageError) {
        console.error("Gagal menyiapkan gambar Purchase Order:", imageError);
        showToast(
          "PO tersimpan, tetapi gambar gagal disiapkan. Silakan coba lagi.",
          "error",
        );
      }
    } else if (action === "print" && outputWindow) {
      outputWindow.document.open();
      outputWindow.document.write(buildPurchaseOrderPrintHtml(order));
      outputWindow.document.close();
    } else if (action === "print") {
      showToast("PO tersimpan, tetapi jendela cetak diblokir. Izinkan pop-up browser.", "error");
    }
  } catch (error) {
    outputWindow?.close();
    if (!["po-items-protected", "po-changed"].includes(error.code))
      console.error("Gagal menyimpan Menu, PO, dan bahan baku:", error);
    showToast(error.message || "Menu, PO, dan bahan baku gagal disimpan ke Firebase.", "error");
  } finally {
    setButtonLoading(button, false);
    otherSubmitButtons.forEach((submitButton) => {
      submitButton.disabled = false;
    });
  }
};

function renderLimbahTable() {
  const tbody = document.getElementById("limbahTableBody");
  const search = document.getElementById("limbahSearch");
  if (!tbody) return;
  const readOnly = [USER_ROLES.NUTRITIONIST, USER_ROLES.ACCOUNTANT].includes(window.appState.access?.role);
  document.querySelector('button[onclick="openLimbahModal()"]')?.classList.toggle("hidden", readOnly);
  if (!window.appState.limbahLoaded) {
    tbody.innerHTML = `<tr><td colspan="5" class="px-5 py-10 text-center text-sky-700"><i class="fa-solid fa-spinner fa-spin mr-2"></i>Memuat data limbah dari Firebase...</td></tr>`;
    return;
  }
  const query = (search?.value || "").trim().toLocaleLowerCase("id-ID");
  const items = [...window.appState.limbah]
    .filter((item) =>
      String(item.nama || "")
        .toLocaleLowerCase("id-ID")
        .includes(query),
    )
    .sort((a, b) =>
      String(b.tanggal || b.createdAt || "").localeCompare(
        String(a.tanggal || a.createdAt || ""),
      ),
    );
  if (!items.length) {
    tbody.innerHTML = `<tr><td colspan="5" class="px-5 py-10 text-center text-slate-400">${query ? "Limbah tidak ditemukan" : "Belum ada data limbah. Tambahkan data pertama."}</td></tr>`;
    renderLimbahPagination(0);
    return;
  }
  const pageSize = window.appState.limbahPageSize || 10;
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  window.appState.limbahPage = Math.min(
    Math.max(1, window.appState.limbahPage || 1),
    pages,
  );
  const start = (window.appState.limbahPage - 1) * pageSize;
  tbody.innerHTML = items
    .slice(start, start + pageSize)
    .map((item) => {
      const photos = Array.isArray(item.fotoLimbah)
        ? item.fotoLimbah.slice(0, 4)
        : [];
      return `<tr class="hover:bg-slate-50/80"><td class="px-5 py-4 whitespace-nowrap">${escapeHtml(formatDateID(item.tanggal || String(item.createdAt || "").slice(0, 10)) || "-")}</td><td class="px-5 py-3"><div class="flex gap-1">${photos.length ? photos.map((photo, index) => `<img src="${escapeHtml(photo.dataUrl || "")}" alt="Foto ${escapeHtml(item.nama || "limbah")} ${index + 1}" loading="lazy" class="h-12 w-14 rounded-lg border border-slate-200 object-cover"/>`).join("") : '<span class="flex h-12 w-14 items-center justify-center rounded-lg bg-slate-50 text-slate-300"><i class="fa-solid fa-recycle"></i></span>'}</div></td><td class="px-5 py-4 font-bold text-slate-800">${escapeHtml(item.nama || "-")}</td><td class="px-5 py-4">${escapeHtml(Number(item.berat || 0).toLocaleString("id-ID", { maximumFractionDigits: 3 }))} kg</td><td class="px-5 py-4 text-right whitespace-nowrap"><button type="button" onclick="viewLimbah('${escapeHtml(item.id)}')" class="p-2 text-emerald-600 hover:bg-emerald-50 rounded-lg" title="Lihat limbah"><i class="fa-solid fa-eye"></i></button>${readOnly ? "" : `<button type="button" onclick="editLimbah('${escapeHtml(item.id)}')" class="p-2 text-sky-600 hover:bg-sky-50 rounded-lg" title="Edit limbah"><i class="fa-solid fa-pen-to-square"></i></button><button type="button" onclick="deleteLimbah('${escapeHtml(item.id)}')" class="p-2 text-red-600 hover:bg-red-50 rounded-lg" title="Hapus limbah"><i class="fa-solid fa-trash-can"></i></button>`}</td></tr>`;
    })
    .join("");
  renderLimbahPagination(items.length);
}

function renderLimbahPagination(total) {
  const container = document.getElementById("limbahPagination");
  if (!container) return;
  const size = window.appState.limbahPageSize || 10;
  const pages = Math.max(1, Math.ceil(total / size));
  const page = Math.min(window.appState.limbahPage || 1, pages);
  const first = total ? (page - 1) * size + 1 : 0;
  const last = Math.min(page * size, total);
  container.innerHTML = `<div class="text-xs text-slate-500">Menampilkan <b>${first}-${last}</b> dari <b>${total}</b> limbah</div><div class="flex items-center gap-2"><label class="flex items-center gap-2 text-xs text-slate-500">Baris<select onchange="changeLimbahPageSize(this.value)" class="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700">${[10, 25, 50].map((n) => `<option value="${n}" ${size === n ? "selected" : ""}>${n}</option>`).join("")}</select></label><button type="button" onclick="changeLimbahPage(-1)" ${page <= 1 ? "disabled" : ""} class="h-8 w-8 rounded-lg border border-slate-200 disabled:opacity-40"><i class="fa-solid fa-chevron-left"></i></button><span class="min-w-20 text-center text-xs">${page} / ${pages}</span><button type="button" onclick="changeLimbahPage(1)" ${page >= pages ? "disabled" : ""} class="h-8 w-8 rounded-lg border border-slate-200 disabled:opacity-40"><i class="fa-solid fa-chevron-right"></i></button></div>`;
}

window.changeLimbahPage = (direction) => {
  window.appState.limbahPage = Math.max(
    1,
    (window.appState.limbahPage || 1) + Number(direction),
  );
  renderLimbahTable();
};
window.changeLimbahPageSize = (size) => {
  window.appState.limbahPageSize = Number(size) || 10;
  window.appState.limbahPage = 1;
  renderLimbahTable();
};

function renderLimbahPhotoPreviews() {
  const container = document.getElementById("limbahPhotoPreviews");
  if (!container) return;
  container.innerHTML = limbahPhotos
    .map(
      (photo, index) =>
        `<div class="relative"><img src="${escapeHtml(photo.dataUrl)}" alt="Pratinjau foto limbah ${index + 1}" class="h-20 w-full rounded-lg border border-slate-200 object-cover"/><button type="button" onclick="removeLimbahPhoto(${index})" aria-label="Hapus foto ${index + 1}" class="absolute -right-1.5 -top-1.5 h-6 w-6 rounded-full bg-rose-600 text-white shadow"><i class="fa-solid fa-xmark"></i></button></div>`,
    )
    .join("");
  const status = document.getElementById("limbahPhotoStatus");
  if (status)
    status.textContent = `${limbahPhotos.length}/4 foto dipilih. JPG, PNG, atau WebP.`;
}

window.handleLimbahPhotoChange = async function (input) {
  const files = Array.from(input.files || []);
  if (!files.length) return;
  if (limbahPhotos.length + files.length > 4) {
    input.value = "";
    showToast("Foto limbah maksimal 4", "error");
    return;
  }
  const version = ++limbahPhotoRequestVersion;
  const status = document.getElementById("limbahPhotoStatus");
  if (status)
    status.innerHTML =
      '<i class="fa-solid fa-spinner fa-spin mr-1"></i>Mengompres foto...';
  try {
    const compressed = [];
    for (const file of files) {
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
        throw new Error("Gunakan foto JPG, PNG, atau WebP.");
      if (file.size > 20 * 1024 * 1024)
        throw new Error("Ukuran foto asli maksimal 20 MB.");
      compressed.push(await compressArrivalPhoto(file));
    }
    if (version !== limbahPhotoRequestVersion) return;
    limbahPhotos = [...limbahPhotos, ...compressed].slice(0, 4);
    renderLimbahPhotoPreviews();
  } catch (error) {
    if (version !== limbahPhotoRequestVersion) return;
    showToast(error.message || "Foto gagal diproses", "error");
    if (status) status.textContent = error.message || "Foto gagal diproses.";
  } finally {
    input.value = "";
  }
};

window.removeLimbahPhoto = function (index) {
  limbahPhotos.splice(index, 1);
  renderLimbahPhotoPreviews();
};

window.openLimbahModal = function (id = "") {
  if (!requireEditPermission("Role Anda hanya dapat melihat data limbah")) return;
  const form = document.getElementById("formLimbah");
  if (!form) return;
  form.reset();
  limbahPhotoRequestVersion += 1;
  limbahPhotos = [];
  document.getElementById("limbahId").value = "";
  document.getElementById("limbahTanggal").value = getLocalDateString();
  document.getElementById("limbahModalTitle").textContent = id
    ? "Edit Limbah"
    : "Tambah Limbah";
  if (id) {
    const item = window.appState.limbah.find((entry) => entry.id === id);
    if (!item) return;
    document.getElementById("limbahId").value = item.id;
    document.getElementById("limbahTanggal").value =
      item.tanggal ||
      String(item.createdAt || "").slice(0, 10) ||
      getLocalDateString();
    document.getElementById("limbahNama").value = item.nama || "";
    document.getElementById("limbahBerat").value = item.berat ?? "";
    limbahPhotos = Array.isArray(item.fotoLimbah)
      ? item.fotoLimbah.slice(0, 4)
      : [];
  }
  renderLimbahPhotoPreviews();
  const modal = document.getElementById("modalLimbah");
  modal.classList.remove("hidden");
  modal.classList.add("flex");
};

window.closeLimbahModal = function () {
  const modal = document.getElementById("modalLimbah");
  modal?.classList.add("hidden");
  modal?.classList.remove("flex");
  limbahPhotoRequestVersion += 1;
};

window.editLimbah = (id) => window.openLimbahModal(id);

window.viewLimbah = function (id) {
  const item = window.appState.limbah.find((entry) => entry.id === id);
  if (!item) return;
  const photos = Array.isArray(item.fotoLimbah)
    ? item.fotoLimbah.slice(0, 4)
    : [];
  const photoHtml = photos.length
    ? photos
        .map(
          (photo, index) =>
            `<img src="${escapeHtml(photo.dataUrl || "")}" alt="Foto ${escapeHtml(item.nama || "limbah")} ${index + 1}" class="h-40 w-full rounded-xl border border-slate-200 object-cover"/>`,
        )
        .join("")
    : '<div class="col-span-full rounded-xl bg-slate-50 p-8 text-center text-sm text-slate-400">Belum ada foto limbah.</div>';
  document.getElementById("limbahViewTitle").textContent =
    item.nama || "Detail Limbah";
  document.getElementById("limbahViewDetails").innerHTML =
    `<div><p class="text-xs text-slate-500">Tanggal</p><p class="mt-1 font-semibold text-slate-800">${escapeHtml(formatDateID(item.tanggal || String(item.createdAt || "").slice(0, 10)) || "-")}</p></div><div><p class="text-xs text-slate-500">Berat</p><p class="mt-1 font-semibold text-slate-800">${escapeHtml(Number(item.berat || 0).toLocaleString("id-ID", { maximumFractionDigits: 3 }))} kg</p></div>`;
  document.getElementById("limbahViewPhotos").innerHTML = photoHtml;
  const modal = document.getElementById("modalLimbahView");
  modal.classList.remove("hidden");
  modal.classList.add("flex");
};

window.closeLimbahView = function () {
  const modal = document.getElementById("modalLimbahView");
  modal?.classList.add("hidden");
  modal?.classList.remove("flex");
};

window.saveLimbah = async function (event) {
  event.preventDefault();
  if (!requireEditPermission("Role Anda hanya dapat melihat data limbah")) return;
  const nama = document.getElementById("limbahNama").value.trim();
  const tanggal = document.getElementById("limbahTanggal").value;
  const berat = Number(document.getElementById("limbahBerat").value);
  if (
    !tanggal ||
    !nama ||
    !Number.isFinite(berat) ||
    berat <= 0 ||
    limbahPhotos.length > 4
  ) {
    showToast(
      "Isi tanggal, nama limbah, dan berat lebih dari 0 kg; maksimal 4 foto",
      "error",
    );
    return;
  }
  const id =
    document.getElementById("limbahId").value || `limbah_${Date.now()}`;
  const previous = window.appState.limbah.find((item) => item.id === id);
  const now = new Date().toISOString();
  const data = {
    tanggal,
    nama,
    berat,
    fotoLimbah: limbahPhotos.slice(0, 4),
    updatedAt: now,
    ...(previous
      ? {}
      : { createdAt: now, createdBy: window.appState.user?.uid || "" }),
  };
  const button = document.getElementById("saveLimbahBtn");
  setButtonLoading(button, true, "Menyimpan...");
  try {
    await setDoc(doc(db, "limbah", id), data, { merge: true });
    showToast("Data limbah berhasil disimpan", "success");
    window.closeLimbahModal();
  } catch (error) {
    console.error("Gagal menyimpan limbah:", error);
    showToast(error.message || "Data limbah gagal disimpan", "error");
  } finally {
    setButtonLoading(button, false);
  }
};

window.deleteLimbah = async function (id) {
  if (!requireEditPermission("Role Anda hanya dapat melihat data limbah")) return;
  const item = window.appState.limbah.find((entry) => entry.id === id);
  if (!item || !(await showConfirmModal(`Hapus data limbah "${item.nama}"?`, "Ya, hapus data"))) return;
  try {
    await deleteDoc(doc(db, "limbah", id));
    await showSuccessModal("Data limbah berhasil dihapus.");
  } catch (error) {
    console.error("Gagal menghapus limbah:", error);
    showToast(error.message || "Data limbah gagal dihapus", "error");
  }
};

let usersListenerStarted = false;

function setupUsersListener() {
  if (usersListenerStarted || !isSuperAdmin()) return;
  usersListenerStarted = true;
  window.appState.usersLoaded = false;
  renderUsersTable();
  onSnapshot(
    collection(db, "app_users"),
    (snapshot) => {
      window.appState.users = snapshot.docs
        .map((userDoc) => ({
          id: userDoc.id,
          ...userDoc.data(),
        }))
        .sort((a, b) =>
          String(a.email || a.id).localeCompare(String(b.email || b.id)),
        );
      window.appState.usersLoaded = true;
      renderUsersTable();
      renderPMCards();
      renderDashboardOperationsPanels();
    },
    (error) => {
      console.error("Gagal memuat daftar pengguna:", error);
      window.appState.users = [];
      window.appState.usersLoaded = true;
      renderUsersTable();
      renderPMCards();
      renderDashboardOperationsPanels();
      showToast(
        "Daftar pengguna gagal dimuat. Periksa Firestore Rules.",
        "error",
      );
    },
  );
}

function renderUsersTable() {
  const tbody = document.getElementById("usersTableBody");
  if (!tbody) return;
  if (!isSuperAdmin()) {
    tbody.innerHTML = `<tr><td colspan="5" class="px-5 py-10 text-center text-rose-600">Halaman ini khusus Super Admin.</td></tr>`;
    return;
  }
  if (!window.appState.usersLoaded) {
    tbody.innerHTML = `<tr><td colspan="5" class="px-5 py-10 text-center text-sky-700"><i class="fa-solid fa-spinner fa-spin mr-2"></i>Memuat akun yang diizinkan...</td></tr>`;
    return;
  }
  const pageSize = window.appState.userPageSize || 10;
  const pages = Math.max(1, Math.ceil(window.appState.users.length / pageSize));
  window.appState.userPage = Math.min(
    Math.max(1, window.appState.userPage || 1),
    pages,
  );
  const start = (window.appState.userPage - 1) * pageSize;
  const users = window.appState.users.slice(start, start + pageSize);
  if (!users.length) {
    tbody.innerHTML = `<tr><td colspan="5" class="px-5 py-10 text-center text-slate-400">Belum ada akun yang diizinkan.</td></tr>`;
  } else {
    tbody.innerHTML = users
      .map((account) => {
        const isSelf =
          normalizeAccountEmail(account.email || account.id) ===
          normalizeAccountEmail(window.appState.user?.email);
        const roleLabel = getRoleLabel(account.role);
        const accountKey = encodeURIComponent(account.id);
        return `<tr class="hover:bg-slate-50/80">
        <td class="px-5 py-4"><span class="block font-semibold text-slate-800">${escapeHtml([account.displayName || account.name || account.driverName || "Nama belum diisi", account.gelar].filter(Boolean).join(", "))}${isSelf ? ' <span class="ml-1 text-[10px] text-sky-600">(Anda)</span>' : ""}</span><span class="mt-1 block text-[11px] text-slate-500">${escapeHtml(account.email || account.id)}</span></td>
        <td class="px-5 py-4"><span class="rounded-full px-2.5 py-1 text-[10px] font-bold ${account.role === USER_ROLES.SUPER_ADMIN ? "bg-violet-100 text-violet-700" : account.role === USER_ROLES.ASLAP ? "bg-emerald-100 text-emerald-700" : account.role === USER_ROLES.NUTRITIONIST ? "bg-amber-100 text-amber-700" : account.role === USER_ROLES.ACCOUNTANT ? "bg-indigo-100 text-indigo-700" : "bg-sky-100 text-sky-700"}">${roleLabel}</span></td>
        <td class="px-5 py-4"><span class="rounded-full px-2.5 py-1 text-[10px] font-bold ${account.active === true ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-500"}">${account.active === true ? "Aktif" : "Nonaktif"}</span></td>
        <td class="px-5 py-4 text-slate-500">${escapeHtml(account.createdAt ? formatDateID(String(account.createdAt).slice(0, 10)) : "-")}</td>
        <td class="px-5 py-4 text-right whitespace-nowrap">
          <button type="button" onclick="editAppUser(decodeURIComponent('${accountKey}'))" title="${isSelf ? "Ubah profil sendiri" : "Ubah akses pengguna"}" class="p-2 text-sky-600 hover:bg-sky-50 rounded-lg"><i class="fa-solid fa-pen-to-square"></i></button>
          <button type="button" onclick="removeAppUser(decodeURIComponent('${accountKey}'))" ${isSelf ? "disabled title='Tidak dapat menghapus akun sendiri'" : "title='Hapus akses pengguna'"} class="p-2 text-rose-600 hover:bg-rose-50 rounded-lg disabled:opacity-40"><i class="fa-solid fa-user-xmark"></i></button>
        </td>
      </tr>`;
      })
      .join("");
  }
  renderUsersPagination();
}

function renderUsersPagination() {
  const container = document.getElementById("usersPagination");
  if (!container) return;
  const total = window.appState.users.length;
  const size = window.appState.userPageSize || 10;
  const pages = Math.max(1, Math.ceil(total / size));
  const page = Math.min(window.appState.userPage || 1, pages);
  container.innerHTML = `<div class="text-xs text-slate-500">${total ? (page - 1) * size + 1 : 0}-${Math.min(page * size, total)} dari ${total} akun</div><div class="flex items-center gap-2"><label class="flex items-center gap-2 text-xs text-slate-500">Baris<select onchange="changeUserPageSize(this.value)" class="rounded-lg border border-slate-200 bg-white px-2 py-1.5">${[10, 25, 50].map((n) => `<option value="${n}" ${n === size ? "selected" : ""}>${n}</option>`).join("")}</select></label><button type="button" onclick="changeUserPage(-1)" ${page <= 1 ? "disabled" : ""} class="h-8 w-8 rounded-lg border disabled:opacity-40"><i class="fa-solid fa-chevron-left"></i></button><span class="min-w-16 text-center text-xs">${page} / ${pages}</span><button type="button" onclick="changeUserPage(1)" ${page >= pages ? "disabled" : ""} class="h-8 w-8 rounded-lg border disabled:opacity-40"><i class="fa-solid fa-chevron-right"></i></button></div>`;
}

window.changeUserPage = function (direction) {
  window.appState.userPage = Math.max(
    1,
    (window.appState.userPage || 1) + Number(direction),
  );
  renderUsersTable();
};

window.changeUserPageSize = function (size) {
  window.appState.userPageSize = Number(size) || 10;
  window.appState.userPage = 1;
  renderUsersTable();
};

window.openAppUserModal = function (email = "") {
  if (!isSuperAdmin())
    return showToast(
      "Hanya Super Admin yang dapat mengelola pengguna",
      "error",
    );
  const form = document.getElementById("formAppUser");
  if (!form) return;
  form.reset();
  document.getElementById("appUserOriginalEmail").value = "";
  document.getElementById("appUserEmail").disabled = false;
  document.getElementById("appUserEmail").value = "";
  document.getElementById("appUserDisplayName").value = "";
  document.getElementById("appUserDegree").value = "";
  document.getElementById("appUserRole").value = USER_ROLES.LOGISTICS;
  document.getElementById("appUserRole").disabled = false;
  document.getElementById("appUserDriverName").value = "";
  document.getElementById("appUserDriverPhone").value = "";
  document.getElementById("appUserDriverPlate").value = "";
  window.appUserSignatureDraft = "";
  window.appUserSignatureRemoved = false;
  const signaturePreview = document.getElementById("appUserSignaturePreview");
  const signatureEmpty = document.getElementById("appUserSignatureEmpty");
  const signatureStatus = document.getElementById("appUserSignatureStatus");
  const signatureFile = document.getElementById("appUserSignatureFile");
  const signatureActions = document.getElementById("appUserSignatureActions");
  const removeSignature = document.getElementById("removeAppUserSignatureBtn");
  if (signaturePreview) { signaturePreview.removeAttribute("src"); signaturePreview.classList.add("hidden"); }
  signatureEmpty?.classList.remove("hidden");
  if (signatureStatus) signatureStatus.textContent = "PNG, JPG, atau WebP maksimal 2 MB.";
  if (signatureFile) signatureFile.value = "";
  signatureActions?.classList.add("hidden");
  removeSignature?.classList.add("hidden");
  document.getElementById("appUserActive").checked = true;
  document.getElementById("appUserActive").disabled = false;
  document.getElementById("appUserSelfEditNotice")?.classList.add("hidden");
  document.getElementById("appUserModalTitle").textContent = "Tambah Pengguna";
  if (email) {
    const account = window.appState.users.find((item) => item.id === email);
    if (!account) return;
    document.getElementById("appUserOriginalEmail").value = account.id;
    document.getElementById("appUserEmail").value = account.email || account.id;
    document.getElementById("appUserEmail").disabled = true;
    document.getElementById("appUserDisplayName").value = account.displayName || account.name || account.driverName || "";
    document.getElementById("appUserDegree").value = account.gelar || "";
    document.getElementById("appUserRole").value =
      account.role || USER_ROLES.LOGISTICS;
    document.getElementById("appUserActive").checked = account.active === true;
    const isSelf = normalizeAccountEmail(account.email || account.id) === normalizeAccountEmail(window.appState.user?.email);
    document.getElementById("appUserRole").disabled = isSelf;
    document.getElementById("appUserActive").disabled = isSelf;
    document.getElementById("appUserSelfEditNotice")?.classList.toggle("hidden", !isSelf);
    document.getElementById("appUserDriverName").value = account.driverName || "";
    document.getElementById("appUserDriverPhone").value = account.driverPhone || "";
    document.getElementById("appUserDriverPlate").value = account.platNomor || "";
    const legacySignatureKey = {
      [USER_ROLES.SPPG_PIC]: "sppPicSignatureDataUrl",
      [USER_ROLES.ACCOUNTANT]: "sppAccountantSignatureDataUrl",
      [USER_ROLES.SPPG_HEAD]: "sppHeadSignatureDataUrl",
    }[account.role];
    window.appUserSignatureDraft = String(account.signatureDataUrl || (legacySignatureKey ? getSppHeaderSettings()[legacySignatureKey] : "") || "");
    if (window.appUserSignatureDraft && signaturePreview) {
      signaturePreview.src = window.appUserSignatureDraft;
      signaturePreview.classList.remove("hidden");
      signatureEmpty?.classList.add("hidden");
      signatureActions?.classList.remove("hidden");
      removeSignature?.classList.remove("hidden");
      if (signatureStatus) signatureStatus.textContent = "Tanda tangan akun ini tersimpan.";
    }
    document.getElementById("appUserModalTitle").textContent =
      isSelf ? "Ubah Profil Saya" : "Atur Akses Pengguna";
  }
  window.updateAppUserDriverFields();
  window.updateAppUserRoleFields();
  const modal = document.getElementById("modalAppUser");
  modal?.classList.remove("hidden");
  modal?.classList.add("flex");
};

window.updateAppUserDriverFields = function () {
  const isDriver = document.getElementById("appUserRole")?.value === USER_ROLES.DRIVER;
  const signerRoles = [USER_ROLES.SPPG_PIC, USER_ROLES.ACCOUNTANT, USER_ROLES.SPPG_HEAD];
  const isSigner = signerRoles.includes(document.getElementById("appUserRole")?.value);
  document.getElementById("appUserDriverFields")?.classList.toggle("hidden", !isDriver);
  document.getElementById("appUserSignatureFields")?.classList.toggle("hidden", !isSigner);
  const name = document.getElementById("appUserDriverName");
  const plate = document.getElementById("appUserDriverPlate");
  if (name) name.required = isDriver;
  if (plate) plate.required = isDriver;
};

window.updateAppUserRoleFields = function () {
  window.updateAppUserDriverFields();
  const role = document.getElementById("appUserRole")?.value;
  const degreeRoles = [
    USER_ROLES.LOGISTICS,
    USER_ROLES.ASLAP,
    USER_ROLES.NUTRITIONIST,
    USER_ROLES.ACCOUNTANT,
    USER_ROLES.SPPG_PIC,
    USER_ROLES.SPPG_HEAD,
  ];
  document.getElementById("appUserDegreeFields")?.classList.toggle("hidden", !degreeRoles.includes(role));
};

window.removeAppUserSignature = function () {
  window.appUserSignatureDraft = "";
  window.appUserSignatureRemoved = true;
  const preview = document.getElementById("appUserSignaturePreview");
  preview?.removeAttribute("src");
  preview?.classList.add("hidden");
  document.getElementById("appUserSignatureEmpty")?.classList.remove("hidden");
  document.getElementById("appUserSignatureFile").value = "";
  document.getElementById("appUserSignatureStatus").textContent = "Tanda tangan akan dihapus saat disimpan.";
  document.getElementById("appUserSignatureActions")?.classList.add("hidden");
  document.getElementById("removeAppUserSignatureBtn")?.classList.add("hidden");
};

window.handleAppUserSignatureDrop = function (event) {
  const file = event.dataTransfer?.files?.[0];
  const input = document.getElementById("appUserSignatureFile");
  if (!file || !input) return;
  try {
    const transfer = new DataTransfer();
    transfer.items.add(file);
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  } catch {
    showToast("Gagal membaca gambar. Klik area unggah untuk memilih file.", "error");
  }
};

document.getElementById("appUserSignatureFile")?.addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  const status = document.getElementById("appUserSignatureStatus");
  const preview = document.getElementById("appUserSignaturePreview");
  const empty = document.getElementById("appUserSignatureEmpty");
  const actions = document.getElementById("appUserSignatureActions");
  const remove = document.getElementById("removeAppUserSignatureBtn");
  if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 2 * 1024 * 1024) {
    event.target.value = "";
    status.textContent = "Pilih gambar PNG, JPG, atau WebP maksimal 2 MB.";
    status.className = "mt-1.5 text-[10px] text-rose-600";
    return;
  }
  status.textContent = "Menyiapkan pratinjau tanda tangan...";
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1000 / bitmap.width, 420 / bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    let quality = 0.82;
    let blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", quality));
    while (blob && blob.size > 95 * 1024 && quality > 0.3) {
      quality -= 0.1;
      blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", quality));
    }
    if (!blob || blob.size > 100 * 1024) throw new Error("Ukuran tanda tangan masih terlalu besar.");
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Gambar tidak dapat dibaca."));
      reader.readAsDataURL(blob);
    });
    window.appUserSignatureDraft = dataUrl;
    window.appUserSignatureRemoved = false;
    preview.src = dataUrl;
    preview.classList.remove("hidden");
    empty.classList.add("hidden");
    actions.classList.remove("hidden");
    remove.classList.remove("hidden");
    status.textContent = "Pratinjau siap. Tanda tangan disimpan bersama akun.";
    status.className = "mt-1.5 text-[10px] text-emerald-700";
  } catch (error) {
    status.textContent = error.message || "Gagal memuat gambar.";
  }
});

window.editAppUser = function (email) {
  window.openAppUserModal(email);
};

window.closeAppUserModal = function () {
  const modal = document.getElementById("modalAppUser");
  modal?.classList.add("hidden");
  modal?.classList.remove("flex");
};

window.saveAppUser = async function (event) {
  event.preventDefault();
  if (!isSuperAdmin())
    return showToast(
      "Hanya Super Admin yang dapat mengelola pengguna",
      "error",
    );
  const email = normalizeAccountEmail(
    document.getElementById("appUserEmail").value,
  );
  const displayName = String(document.getElementById("appUserDisplayName").value || "").trim();
  const gelar = String(document.getElementById("appUserDegree").value || "").trim().replace(/^,+|,+$/g, "");
  const originalEmail = document.getElementById("appUserOriginalEmail").value;
  let role = document.getElementById("appUserRole").value;
  let active = document.getElementById("appUserActive").checked;
  const driverName = document.getElementById("appUserDriverName").value.trim();
  const driverPhone = document.getElementById("appUserDriverPhone").value.trim();
  const platNomor = document.getElementById("appUserDriverPlate").value.trim().toUpperCase();
  if (
    !displayName ||
    !email ||
    !email.includes("@") ||
    !Object.values(USER_ROLES).includes(role)
  ) {
    showToast("Email Google atau role tidak valid", "error");
    return;
  }
  if (role === USER_ROLES.DRIVER && (!driverName || !platNomor)) {
    showToast("Isi nama driver dan plat nomor kendaraan", "error");
    return;
  }
  const existing = window.appState.users.find(
    (account) => account.id === originalEmail,
  );
  const isSelf = Boolean(existing && normalizeAccountEmail(existing.email || existing.id) === normalizeAccountEmail(window.appState.user?.email));
  if (isSelf) {
    // Self-service edits may update profile details, but must not change
    // the account's own authorization or access status.
    role = existing.role;
    active = existing.active === true;
  }
  if (
    !originalEmail &&
    window.appState.users.some(
      (account) => normalizeAccountEmail(account.email || account.id) === email,
    )
  ) {
    showToast(
      "Email ini sudah terdaftar. Pilih Ubah Akses pada akun tersebut.",
      "error",
    );
    return;
  }
  if (
    existing &&
    existing.role === USER_ROLES.SUPER_ADMIN &&
    existing.active === true &&
    (!active || role !== USER_ROLES.SUPER_ADMIN)
  ) {
    const activeSuperAdmins = window.appState.users.filter(
      (account) =>
        account.role === USER_ROLES.SUPER_ADMIN && account.active === true,
    ).length;
    if (activeSuperAdmins <= 1)
      return showToast("Minimal harus ada satu Super Admin aktif", "error");
  }
  const button = document.getElementById("saveAppUserBtn");
  setButtonLoading(button, true, "Menyimpan...");
  try {
    const now = new Date().toISOString();
    const editableSignerRoles = [USER_ROLES.SPPG_PIC, USER_ROLES.ACCOUNTANT, USER_ROLES.SPPG_HEAD];
    const editableDegreeRoles = [USER_ROLES.LOGISTICS, USER_ROLES.ASLAP, USER_ROLES.NUTRITIONIST, USER_ROLES.ACCOUNTANT, USER_ROLES.SPPG_PIC, USER_ROLES.SPPG_HEAD];
    const userPayload = isSelf
      ? {
          email,
          displayName,
          ...(editableDegreeRoles.includes(role) ? { gelar } : {}),
          ...(editableSignerRoles.includes(role)
            ? window.appUserSignatureRemoved
              ? { signatureDataUrl: deleteField() }
              : window.appUserSignatureDraft
                ? { signatureDataUrl: window.appUserSignatureDraft }
                : {}
            : {}),
          updatedAt: now,
        }
      : {
          email,
          displayName,
          ...(editableDegreeRoles.includes(role)
            ? { gelar }
            : { gelar: deleteField() }),
          role,
          active,
          ...(window.appUserSignatureRemoved || !editableSignerRoles.includes(role)
            ? { signatureDataUrl: deleteField() }
            : window.appUserSignatureDraft
              ? { signatureDataUrl: window.appUserSignatureDraft }
              : {}),
          ...(role === USER_ROLES.DRIVER
            ? { driverName: driverName || displayName, driverPhone, platNomor }
            : { driverName: deleteField(), driverPhone: deleteField(), platNomor: deleteField() }),
          ...(existing
            ? {}
            : {
                createdAt: now,
                createdBy: normalizeAccountEmail(window.appState.user?.email),
              }),
          updatedAt: now,
        };
    await setDoc(
      doc(db, "app_users", originalEmail || email),
      userPayload,
      { merge: true },
    );
    if (role === USER_ROLES.DRIVER) {
      await setDoc(doc(db, "drivers", email), {
        email,
        name: driverName,
        phone: driverPhone,
        platNomor,
        active,
        updatedAt: now,
      }, { merge: true });
    } else if (existing?.role === USER_ROLES.DRIVER) {
      await deleteDoc(doc(db, "drivers", email));
    }
    const signerSettingsByRole = {
      [USER_ROLES.SPPG_PIC]: ["sppPicName", "sppPicSignatureDataUrl"],
      [USER_ROLES.ACCOUNTANT]: ["sppAccountantName", "sppAccountantSignatureDataUrl"],
      [USER_ROLES.SPPG_HEAD]: ["sppHeadName", "sppHeadSignatureDataUrl"],
    };
    const signerFields = {};
    const affectedSignerRoles = new Set([existing?.role, role].filter((item) => Object.hasOwn(signerSettingsByRole, item)));
    affectedSignerRoles.forEach((signerRole) => {
      const [nameKey, signatureKey] = signerSettingsByRole[signerRole];
      if (signerRole === role && active) {
        signerFields[nameKey] = `${displayName}${gelar ? `, ${gelar}` : ""}`;
        signerFields[signatureKey] = window.appUserSignatureDraft || "";
      } else {
        signerFields[nameKey] = deleteField();
        signerFields[signatureKey] = deleteField();
      }
    });
    if (Object.keys(signerFields).length) {
      await setDoc(doc(db, "app_settings", "organization"), {
        ...signerFields,
        updatedAt: now,
        updatedBy: normalizeAccountEmail(window.appState.user?.email),
      }, { merge: true });
    }
    showToast(
      originalEmail
        ? "Akses pengguna berhasil diperbarui."
        : "Pengguna berhasil ditambahkan dan dapat masuk dengan akun Google tersebut.",
      "success",
    );
    window.closeAppUserModal();
  } catch (error) {
    console.error("Gagal menyimpan akses pengguna:", error);
    showToast(
      error.code === "permission-denied"
        ? "Akses ditolak. Pastikan Anda masuk sebagai Super Admin dan Firestore Rules sudah diperbarui."
        : error.message || "Akses pengguna gagal disimpan",
      "error",
    );
  } finally {
    setButtonLoading(button, false);
  }
};

window.removeAppUser = async function (email) {
  if (!isSuperAdmin())
    return showToast(
      "Hanya Super Admin yang dapat mengelola pengguna",
      "error",
    );
  const account = window.appState.users.find((item) => item.id === email);
  if (
    !account ||
    normalizeAccountEmail(account.email || account.id) ===
      normalizeAccountEmail(window.appState.user?.email)
  )
    return;
  if (
    account.role === USER_ROLES.SUPER_ADMIN &&
    account.active === true &&
    window.appState.users.filter(
      (item) => item.role === USER_ROLES.SUPER_ADMIN && item.active === true,
    ).length <= 1
  ) {
    return showToast("Minimal harus ada satu Super Admin aktif", "error");
  }
  if (!(await showConfirmModal(`Cabut akses untuk ${account.email || email}?`, "Ya, cabut akses"))) return;
  try {
    await deleteDoc(doc(db, "app_users", email));
    if (account.role === USER_ROLES.DRIVER) await deleteDoc(doc(db, "drivers", email));
    await showSuccessModal("Akses akun berhasil dicabut.");
  } catch (error) {
    console.error("Gagal mencabut akses pengguna:", error);
    showToast(error.message || "Akses akun gagal dicabut", "error");
  }
};

function getKitchenProfile() {
  return getSppHeaderSettings();
}

function getKitchenLocation() {
  try {
    const settings = getKitchenProfile();
    const latitude = Number(settings.kitchenLatitude);
    const longitude = Number(settings.kitchenLongitude);
    if (
      settings.kitchenLatitude == null ||
      settings.kitchenLatitude === "" ||
      settings.kitchenLongitude == null ||
      settings.kitchenLongitude === "" ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    )
      return null;
    return {
      latitude,
      longitude,
      name: settings.kitchenName || "Dapur MBG",
      address: settings.kitchenAddress || "",
    };
  } catch {
    return null;
  }
}

function getPMCoordinates(pm) {
  if (
    pm.latitude == null ||
    pm.longitude == null ||
    pm.latitude === "" ||
    pm.longitude === ""
  )
    return null;
  const latitude = Number(pm.latitude);
  const longitude = Number(pm.longitude);
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  )
    return null;
  return { latitude, longitude };
}

function getPMRouteRequestData(kitchen) {
  if (!kitchen) return null;
  const destinations = window.appState.pms
    .map((pm) => ({ pm, coordinates: getPMCoordinates(pm) }))
    .filter((item) => item.coordinates);
  if (!destinations.length) return null;
  const points = [
    `${kitchen.longitude},${kitchen.latitude}`,
    ...destinations.map(
      ({ coordinates }) => `${coordinates.longitude},${coordinates.latitude}`,
    ),
  ];
  const key = JSON.stringify([
    points,
    destinations.map(({ pm }) => String(pm.id)),
  ]);
  return { destinations, points, key };
}

async function loadPMRouteMetrics(requestData) {
  if (!requestData || window.appState.pmRouteLoadingKey === requestData.key)
    return;
  window.appState.pmRouteLoadingKey = requestData.key;
  const params = new URLSearchParams({
    sources: "0",
    destinations: requestData.destinations
      .map((_, index) => index + 1)
      .join(";"),
    annotations: "distance,duration",
  });
  const coordinates = requestData.points.join(";");
  try {
    const response = await fetch(
      `https://router.project-osrm.org/table/v1/driving/${coordinates}?${params.toString()}`,
    );
    if (!response.ok) throw new Error("Layanan rute tidak merespons.");
    const result = await response.json();
    if (
      result.code !== "Ok" ||
      !result.distances?.[0] ||
      !result.durations?.[0]
    ) {
      throw new Error("Rute jalan tidak ditemukan.");
    }
    window.appState.pmRouteMetrics = {
      key: requestData.key,
      byId: Object.fromEntries(
        requestData.destinations.map(({ pm }, index) => [
          String(pm.id),
          result.distances[0][index] == null ||
          result.durations[0][index] == null
            ? null
            : {
                distanceMeters: result.distances[0][index],
                durationSeconds: result.durations[0][index],
              },
        ]),
      ),
    };
  } catch (error) {
    window.appState.pmRouteMetrics = {
      key: requestData.key,
      error: true,
      byId: {},
    };
    console.warn("PM road route estimates could not be loaded:", error);
  } finally {
    if (window.appState.pmRouteLoadingKey === requestData.key) {
      window.appState.pmRouteLoadingKey = null;
    }
    const currentKitchen = getKitchenLocation();
    const currentRequest = getPMRouteRequestData(currentKitchen);
    if (currentRequest?.key === requestData.key) renderPMCards();
  }
}

function formatRouteDistance(meters) {
  return meters < 1000
    ? `${Math.round(meters).toLocaleString("id-ID")} m`
    : `${(meters / 1000).toLocaleString("id-ID", { maximumFractionDigits: 1 })} km`;
}

function formatRouteDuration(seconds) {
  const totalMinutes = Math.max(1, Math.round(seconds / 60));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours
    ? `${hours} jam${minutes ? ` ${minutes} menit` : ""}`
    : `${totalMinutes} menit`;
}

function getPMDataIssues(pm) {
  const issues = [];
  if (!String(pm?.nama || "").trim()) issues.push("Nama belum diisi");
  if (!String(pm?.lokasi || "").trim()) issues.push("Lokasi belum diisi");
  if (!getPMCoordinates(pm)) issues.push("Koordinat belum lengkap");
  if (pm?.jenis === "B3") {
    const kaderEmail = normalizeAccountEmail(pm.emailKader || pm.kaderEmail || pm.picEmail);
    if (!kaderEmail) issues.push("Email kader B3 belum ditambahkan");
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(kaderEmail)) issues.push("Format email kader B3 tidak valid");
  } else if (!normalizeAccountEmailList(pm?.picEmails?.length ? pm.picEmails : pm?.picEmail).length) {
    issues.push("Email PIC belum ditambahkan");
  }
  if (getPMTotal({ ...pm, status: "Aktif" }) <= 0) issues.push("Jumlah penerima belum diisi");
  return issues;
}

function getPMPicAccountState(email) {
  if (!window.appState.usersLoaded) return { label: "Status akun belum dicek", tone: "slate" };
  const account = (window.appState.users || []).find((item) => normalizeAccountEmail(item.id || item.email) === email);
  if (!account) return { label: "Akun belum dibuat", tone: "amber" };
  if (account.active === false) return { label: "Akun nonaktif", tone: "rose" };
  if (account.role !== USER_ROLES.SCHOOL_PIC) return { label: "Periksa role akun", tone: "amber" };
  return { label: "Akun PIC aktif", tone: "emerald" };
}

function renderPMCards() {
  const container = document.getElementById("pmCardsContainer");
  if (!container) return;
  const canEdit = canEditPM();
  updateActivePmBastCount();
  document.querySelectorAll('#view-pm .pm-card-actions')
    .forEach((element) => element.classList.toggle("hidden", !canEdit));
  document.querySelectorAll('button[onclick="openModalPM()"]')
    .forEach((button) => button.classList.toggle("hidden", !canEdit));
  document.querySelectorAll('button[onclick="saveDailyPMSnapshot()"]')
    .forEach((button) => button.classList.toggle("hidden", !canEdit));

  renderPMMap();
  renderPMSummary();
  const kitchen = getKitchenLocation();
  const routeRequest = getPMRouteRequestData(kitchen);
  if (
    routeRequest &&
    window.appState.pmRouteMetrics?.key !== routeRequest.key
  ) {
    loadPMRouteMetrics(routeRequest);
  }
  const routeMetrics =
    window.appState.pmRouteMetrics?.key === routeRequest?.key
      ? window.appState.pmRouteMetrics
      : null;
  if (!window.appState.pmsLoaded) {
    container.innerHTML = `<div class="md:col-span-2 lg:col-span-3 rounded-2xl border border-sky-100 bg-white py-10 text-center text-sm font-medium text-sky-700"><i class="fa-solid fa-spinner fa-spin mr-2"></i>Memuat data penerima manfaat dari Firebase...</div>`;
    return;
  }

  const search = String(document.getElementById("pmListSearch")?.value || "").trim().toLocaleLowerCase("id");
  const typeFilter = document.getElementById("pmFilterType")?.value || "all";
  const statusFilter = document.getElementById("pmFilterStatus")?.value || "Aktif";
  const completenessFilter = document.getElementById("pmFilterCompleteness")?.value || "all";
  const filteredPMs = window.appState.pms.filter((pm) => {
    const emails = pm.jenis === "B3"
      ? [normalizeAccountEmail(pm.emailKader || pm.kaderEmail || pm.picEmail)].filter(Boolean)
      : normalizeAccountEmailList(pm.picEmails?.length ? pm.picEmails : pm.picEmail);
    const searchable = [pm.nama, pm.lokasi, pm.jenis, ...emails].join(" ").toLocaleLowerCase("id");
    const isActive = (pm.status || "Aktif") === "Aktif";
    const isComplete = getPMDataIssues(pm).length === 0;
    return (!search || searchable.includes(search))
      && (typeFilter === "all" || pm.jenis === typeFilter)
      && (statusFilter === "all" || (isActive ? "Aktif" : "Nonaktif") === statusFilter)
      && (completenessFilter === "all" || (completenessFilter === "complete" ? isComplete : !isComplete));
  });
  const activePMs = filteredPMs.filter((pm) => (pm.status || "Aktif") === "Aktif");
  const inactivePMs = filteredPMs.filter((pm) => (pm.status || "Aktif") === "Nonaktif");
  const countLabel = document.getElementById("pmListCount");
  if (countLabel) countLabel.textContent = `${filteredPMs.length} dari ${window.appState.pms.length} PM`;
  if (!filteredPMs.length) {
    container.innerHTML = `<div class="md:col-span-2 xl:col-span-3 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-10 text-center text-sm text-slate-500"><i class="fa-solid fa-magnifying-glass mb-2 block text-lg text-slate-300"></i>${window.appState.pms.length ? "Tidak ada PM yang cocok dengan pencarian atau filter." : "Belum ada data penerima manfaat."}</div>`;
    return;
  }

  container.innerHTML = `${
    activePMs.length
      ? activePMs
          .map((pm) => {
            const accent =
              {
                SD: "bg-sky-500",
                TK: "bg-amber-500",
                SMP: "bg-violet-500",
                SMA: "bg-rose-500",
                B3: "bg-emerald-500",
              }[pm.jenis] || "bg-sky-500";
      const cardTotal = getPMTotal(pm);
      const samplePortions = getPorsiSampelPM(pm);
            const mitraIncentive = (cardTotal + samplePortions) * 2000;
            const picIncentiveRate = getPicIncentiveRate(cardTotal + samplePortions);
            const picIncentiveSummary = getPMSchoolIncentiveSummary(pm.id);
            const b3KaderIncentive = pm.jenis === "B3"
              ? getB3KaderIncentiveRate(cardTotal)
              : 0;
            const b3KaderSummary = pm.jenis === "B3" ? getB3KaderIncentiveSummary(pm.id) : null;
            const picPeriodLabel = picIncentiveSummary.start && picIncentiveSummary.end
              ? `${formatDateID(picIncentiveSummary.start)} – ${formatDateID(picIncentiveSummary.end)}`
              : "Periode aktif belum diatur";
            const pmCoordinates = getPMCoordinates(pm);
            const pmDataIssues = getPMDataIssues(pm);
            const pmPicEmails = normalizeAccountEmailList(pm.picEmails?.length ? pm.picEmails : pm.picEmail);
            const pmKaderEmail = normalizeAccountEmail(pm.emailKader || pm.kaderEmail || pm.picEmail);
            const pmPicEmailStatus = pm.jenis === "B3"
              ? (pmKaderEmail
                ? `<div class="flex min-w-0 items-center justify-between gap-2"><span class="min-w-0 truncate text-[10px] text-slate-600" title="${escapeHtml(pmKaderEmail)}"><i class="fa-solid fa-envelope mr-1 text-emerald-600"></i>${escapeHtml(pmKaderEmail)}</span><span class="shrink-0 rounded-full bg-emerald-50 px-2 py-1 text-[9px] font-bold text-emerald-700">Email kader</span></div>`
                : '<p class="text-[10px] font-semibold text-rose-700"><i class="fa-solid fa-triangle-exclamation mr-1"></i>Email kader belum ditambahkan</p>')
              : pmPicEmails.length
              ? pmPicEmails.map((email) => {
                  const state = getPMPicAccountState(email);
                  const toneClass = { emerald: "bg-emerald-50 text-emerald-700", amber: "bg-amber-50 text-amber-700", rose: "bg-rose-50 text-rose-700", slate: "bg-slate-100 text-slate-600" }[state.tone] || "bg-slate-100 text-slate-600";
                  return `<div class="flex min-w-0 items-center justify-between gap-2"><span class="min-w-0 truncate text-[10px] text-slate-600" title="${escapeHtml(email)}"><i class="fa-solid fa-envelope mr-1 text-sky-600"></i>${escapeHtml(email)}</span><span class="shrink-0 rounded-full px-2 py-1 text-[9px] font-bold ${toneClass}">${escapeHtml(state.label)}</span></div>`;
                }).join("")
              : '<p class="text-[10px] font-semibold text-rose-700"><i class="fa-solid fa-triangle-exclamation mr-1"></i>Email PIC belum ditambahkan</p>';
            const routeMetric = routeMetrics?.byId?.[String(pm.id)];
            const routeIsLoading = Boolean(
              routeRequest &&
              !routeMetrics &&
              window.appState.pmRouteLoadingKey === routeRequest.key,
            );
            const travelInfo =
              !kitchen || !pmCoordinates
                ? "Atur koordinat dapur dan lokasi PM untuk melihat rute."
                : routeMetric
                  ? `Rute jalan ${formatRouteDistance(routeMetric.distanceMeters)}  -  estimasi ${formatRouteDuration(routeMetric.durationSeconds)}.`
                  : routeIsLoading
                    ? "Menghitung jarak dan waktu rute jalan..."
                    : "Estimasi rute tidak tersedia. Gunakan Direction untuk membuka navigasi.";
            const directionUrl =
              !kitchen || !pmCoordinates
                ? ""
                : `https://www.google.com/maps/dir/?api=1&origin=${kitchen.latitude},${kitchen.longitude}&destination=${pmCoordinates.latitude},${pmCoordinates.longitude}&travelmode=driving`;
            const breakdown =
              pm.jenis === "SD"
                ? `Kelas 1-3: ${pm.kelas13 || 0} | Kelas 4-6: ${pm.kelas46 || 0} | Guru/Tendik: ${pm.guruTendik || 0}`
                : pm.jenis === "B3"
                  ? `Balita: ${pm.balita || 0} | Bumil: ${pm.bumil || 0} | Busui: ${pm.busui || 0}`
                  : `Target: ${pm.target || 0} | Guru/Tendik: ${pm.guruTendik || 0}`;
            const stats =
              pm.jenis === "SD"
                ? `<div><b>${pm.kelas13 || 0}</b><span>Kelas 1-3</span></div><div><b>${pm.kelas46 || 0}</b><span>Kelas 4-6</span></div><div><b>${pm.guruTendik || 0}</b><span>Guru/Tendik</span></div>`
                : pm.jenis === "B3"
                  ? `<div><b>${pm.balita || 0}</b><span>Balita</span></div><div><b>${pm.bumil || 0}</b><span>Bumil</span></div><div><b>${pm.busui || 0}</b><span>Busui</span></div>`
                  : `<div><b>${pm.target || 0}</b><span>Penerima</span></div><div><b>${pm.guruTendik || 0}</b><span>Guru/Tendik</span></div>`;

            return `
        <article class="pm-card">
          <div class="pm-card-accent ${accent}"></div>
          <div class="pm-card-head">
            <span class="pm-type-badge"><i class="fa-solid ${pm.jenis === "B3" ? "fa-people-group" : "fa-school"}"></i>${pm.jenis || "PM"}</span>
            <span class="pm-status pm-status-on"><i class="fa-solid fa-circle"></i>Aktif</span>
          </div>
          <div class="pm-card-title">
            <div><h4>${escapeHtml(pm.nama || "-")}</h4><p><i class="fa-solid fa-location-dot"></i>${escapeHtml(pm.lokasi || "Lokasi belum diisi")}</p></div>
            <div class="pm-total"><b>${(cardTotal + samplePortions).toLocaleString("id-ID")}</b><span>Total Porsi</span></div>
          </div>
          <section class="mt-3 space-y-2 rounded-xl border border-slate-100 bg-slate-50/80 p-3" aria-label="${pm.jenis === "B3" ? "Email kader B3" : "Status akun PIC"}"><div class="flex items-center justify-between gap-2"><span class="text-[10px] font-bold uppercase tracking-wide text-slate-500">${pm.jenis === "B3" ? "Email kader B3" : "Akun PIC"}</span><span class="rounded-full bg-white px-2 py-1 text-[9px] font-bold text-slate-600">${pm.jenis === "B3" ? (pmKaderEmail ? "1 email" : "0 email") : `${pmPicEmails.length} email`}</span></div><div class="space-y-1.5">${pmPicEmailStatus}</div></section>
          ${pmDataIssues.length ? `<div class="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2"><p class="text-[10px] font-bold text-amber-800"><i class="fa-solid fa-circle-exclamation mr-1"></i>${pmDataIssues.length} data perlu dilengkapi</p><p class="mt-1 text-[10px] leading-4 text-amber-700">${pmDataIssues.map(escapeHtml).join(" · ")}</p></div>` : `<p class="mt-3 text-[10px] font-semibold text-emerald-700"><i class="fa-solid fa-circle-check mr-1"></i>Data PM lengkap</p>`}
          <div class="pm-card-stats">${stats}${samplePortions ? `<div><b>${samplePortions}</b><span>Porsi sampel</span></div>` : ""}</div>
          ${pm.jenis === "B3"
            ? `<div class="pm-card-incentive border-emerald-200 bg-emerald-50"><div><span>Insentif PIC Kader B3 / hari aktif</span><small>${cardTotal.toLocaleString("id-ID")} PM · ${b3KaderSummary.days} hari · Total periode ${formatRupiah(b3KaderSummary.total)} · Tarif 0–100: Rp60.000, 101–300: Rp150.000, 301+: Rp250.000</small></div><b>${formatRupiah(b3KaderIncentive)}</b></div>`
            : `<div class="pm-card-incentive"><div><span>Insentif PIC Sekolah / hari aktif</span><small>${(cardTotal + samplePortions).toLocaleString("id-ID")} porsi · ${picIncentiveSummary.days} hari · Total periode ${formatRupiah(picIncentiveSummary.total)} (${picPeriodLabel})</small></div><b>${formatRupiah(picIncentiveRate)}</b></div>`}
          <p class="pm-card-breakdown">${breakdown}</p>
          <div class="pm-card-coordinates"><i class="fa-solid fa-location-crosshairs"></i>${pm.latitude ?? "-"}, ${pm.longitude ?? "-"}</div>
          <div class="pm-card-travel"><div class="pm-travel-icon"><i class="fa-solid fa-route"></i></div><div class="pm-travel-content"><span class="pm-travel-label">Rute perjalanan</span><p class="pm-travel-info">${travelInfo}</p>${directionUrl ? `<a class="pm-direction-button" href="${directionUrl}" target="_blank" rel="noopener"><i class="fa-solid fa-diamond-turn-right"></i><span>Buka petunjuk arah</span><i class="fa-solid fa-arrow-up-right-from-square pm-direction-external"></i></a>` : ""}</div></div>
          ${canEdit ? `<div class="pm-card-actions">
            <button onclick="editPM('${pm.id}')" class="pm-edit-button"><i class="fa-solid fa-pen-to-square"></i>Edit Data</button>
            <button onclick="togglePMStatus('${pm.id}')" class="rounded-xl bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-700" title="Nonaktifkan PM"><i class="fa-solid fa-ban mr-1"></i>Nonaktifkan</button>
            <button onclick="promptDelete('pm', '${pm.id}', '${pm.nama || "PM"}')" class="pm-delete-button" title="Hapus PM"><i class="fa-solid fa-trash-can"></i></button>
          </div>` : ""}
        </article>
      `;
          })
          .join("")
      : ""
  }${inactivePMs.length ? `<div class="md:col-span-2 lg:col-span-3 rounded-xl border border-slate-200 bg-slate-100 p-4"><h3 class="text-xs font-bold text-slate-700">PM Nonaktif (${inactivePMs.length})</h3><div class="mt-2 space-y-2">${inactivePMs.map((pm) => `<div class="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white p-3 text-xs"><div><strong>${escapeHtml(pm.nama || "PM")}</strong><p class="mt-1 text-[10px] text-slate-500">Catatan: ${escapeHtml(pm.catatanNonaktif || "Tidak ada catatan")}${pm.dinonaktifkanPada ? `  -  ${new Date(pm.dinonaktifkanPada).toLocaleDateString("id-ID", { dateStyle: "medium" })}` : ""}</p></div><button onclick="togglePMStatus('${escapeHtml(pm.id)}')" class="rounded-lg bg-emerald-50 px-3 py-2 text-[10px] font-bold text-emerald-700"><i class="fa-solid fa-rotate-left mr-1"></i>Aktifkan kembali</button></div>`).join("")}</div></div>` : ""}`;
}

window.renderPMCards = renderPMCards;

function getPMTotal(pm) {
  if ((pm.status || "Aktif") !== "Aktif") return 0;
  if (pm.jenis === "SD") {
    return (
      Number(pm.kelas13 || 0) +
      Number(pm.kelas46 || 0) +
      Number(pm.guruTendik || 0)
    );
  }
  if (pm.jenis === "B3") {
    return (
      Number(pm.balita || 0) + Number(pm.bumil || 0) + Number(pm.busui || 0)
    );
  }
  return Number(pm.target || 0) + Number(pm.guruTendik || 0);
}

function getPorsiSampelPM(pm) {
  if ((pm.status || "Aktif") !== "Aktif") return 0;
  if (["SD", "TK", "SMP", "SMA"].includes(pm.jenis)) return 2;
  if (pm.jenis === "B3") return 1;
  return 0;
}

function getPorsiBesarPM(pm) {
  if (pm.jenis === "SD")
    return Number(pm.kelas46 || 0) + Number(pm.guruTendik || 0) + getPorsiSampelPM(pm);
  if (pm.jenis === "B3")
    return Number(pm.bumil || 0) + Number(pm.busui || 0) + getPorsiSampelPM(pm);
  if (["SMP", "SMA"].includes(pm.jenis))
    return Number(pm.target || 0) + Number(pm.guruTendik || 0) + getPorsiSampelPM(pm);
  if (pm.jenis === "TK")
    return Number(pm.guruTendik || 0) + getPorsiSampelPM(pm);
  return 0;
}

function renderPMMap() {
  const mapContainer = document.getElementById("pmMap");
  if (!mapContainer || !window.L) return;

  if (!window.appState.pmMap) {
    window.appState.pmMap = window.L.map(mapContainer, {
      zoomControl: false,
      attributionControl: true,
    }).setView([-2.5, 118], 5);
    window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
    }).addTo(window.appState.pmMap);
    window.appState.pmMapMarkers = window.L.layerGroup().addTo(
      window.appState.pmMap,
    );
  }

  window.appState.pmMapMarkers.clearLayers();
  window.appState.pmMapMarkerById = {};
  window.appState.pmMapSearchResults = window.appState.pms
    .filter((pm) => (pm.status || "Aktif") === "Aktif")
    .map((pm) => ({ id: String(pm.id), label: `${pm.nama || "PM tanpa nama"} — ${pm.lokasi || "Lokasi belum diisi"}`, jenis: pm.jenis || "PM", hasCoordinates: Boolean(getPMCoordinates(pm)) }));
  renderPMMapSearchResults();
  const bounds = [];
  const kitchen = getKitchenLocation();
  const mapNote = document.getElementById("pmMapNote");
  if (mapNote) {
    mapNote.textContent = kitchen
      ? "Jarak dan waktu kartu dihitung dari rute jalan."
      : "Atur koordinat dapur di Pengaturan untuk menampilkan pin dan jarak.";
  }
  if (kitchen) {
    const kitchenIcon = window.L.divIcon({
      className: "pm-map-kitchen-marker",
      html: '<span><i class="fa-solid fa-utensils"></i></span>',
      iconSize: [40, 40],
      iconAnchor: [20, 38],
      popupAnchor: [0, -34],
    });
    window.L.marker([kitchen.latitude, kitchen.longitude], {
      icon: kitchenIcon,
    })
      .bindPopup(
        `<div class="pm-map-popup"><strong>${escapeHtml(kitchen.name)}</strong><span>${escapeHtml(kitchen.address || "Lokasi dapur")}</span></div>`,
      )
      .addTo(window.appState.pmMapMarkers);
    bounds.push([kitchen.latitude, kitchen.longitude]);
  }
  window.appState.pms
    .filter((pm) => (pm.status || "Aktif") === "Aktif")
    .forEach((pm) => {
      const coordinates = getPMCoordinates(pm);
      if (!coordinates) return;
      const { latitude, longitude } = coordinates;
      const markerConfig = {
        SD: { color: "#0284c7", icon: "fa-school" },
        TK: { color: "#f59e0b", icon: "fa-school" },
        SMP: { color: "#8b5cf6", icon: "fa-school" },
        SMA: { color: "#ef4444", icon: "fa-school" },
        B3: { color: "#10b981", icon: "fa-house-medical" },
      };
      const marker = markerConfig[pm.jenis] || markerConfig.SD;
      const markerIcon = window.L.divIcon({
        className: "pm-map-marker",
        html: `<span class="${pm.jenis === "B3" ? "pm-marker-health" : "pm-marker-school"}" style="--marker-color: ${marker.color}"><i class="fa-solid ${marker.icon}"></i></span>`,
        iconSize: [36, 44],
        iconAnchor: [18, 42],
        popupAnchor: [0, -38],
      });
      const pmMarker = window.L.marker([latitude, longitude], { icon: markerIcon })
        .bindPopup(
          `<div class="pm-map-popup"><strong>${escapeHtml(pm.nama || "Penerima Manfaat")}</strong><span>${escapeHtml(pm.jenis || "PM")} &middot; ${escapeHtml(pm.lokasi || "-")}</span><b>${(getPMTotal(pm) + getPorsiSampelPM(pm)).toLocaleString("id-ID")} porsi total</b><button onclick="editPM('${escapeHtml(pm.id)}')">Edit data</button></div>`,
        )
        .addTo(window.appState.pmMapMarkers);
      window.appState.pmMapMarkerById[String(pm.id)] = pmMarker;
      bounds.push([latitude, longitude]);
    });

  if (bounds.length) {
    window.appState.pmMap.fitBounds(bounds, { padding: [30, 30], maxZoom: 15 });
  } else {
    window.appState.pmMap.setView([-2.5, 118], 5);
  }
  setTimeout(() => window.appState.pmMap?.invalidateSize(), 100);
}

window.renderPMMapSearchResults = function () {
  const input = document.getElementById("pmMapSearch");
  const results = document.getElementById("pmMapSearchResults");
  if (!input || !results) return;
  const query = input.value.trim().toLocaleLowerCase("id");
  if (!query) {
    results.innerHTML = "";
    results.classList.add("hidden");
    return;
  }
  const matching = window.appState.pmMapSearchResults
    .filter((item) => `${item.label} ${item.jenis}`.toLocaleLowerCase("id").includes(query))
    .slice(0, 7);
  results.innerHTML = matching.length
    ? matching.map((item) => `<button type="button" data-pm-id="${escapeHtml(item.id)}" onclick="focusPMOnMap(this.dataset.pmId)" class="flex w-full items-center gap-3 border-b border-slate-100 px-3 py-2.5 text-left last:border-0 hover:bg-sky-50"><span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${item.jenis === "B3" ? "bg-emerald-50 text-emerald-700" : "bg-sky-50 text-sky-700"}"><i class="fa-solid ${item.jenis === "B3" ? "fa-people-group" : "fa-school"}"></i></span><span class="min-w-0 flex-1"><strong class="block truncate text-xs text-slate-800">${escapeHtml(item.label.split(" — ")[0])}</strong><small class="block truncate text-[10px] text-slate-500">${escapeHtml(item.jenis)} · ${escapeHtml(item.label.split(" — ")[1] || "Lokasi belum diisi")}</small></span><i class="fa-solid ${item.hasCoordinates ? "fa-location-crosshairs text-sky-600" : "fa-triangle-exclamation text-amber-500"} text-xs"></i></button>`).join("")
    : '<p class="px-3 py-4 text-center text-xs text-slate-500">PM tidak ditemukan.</p>';
  results.classList.remove("hidden");
};

window.focusPMOnMap = function (pmId) {
  const pm = window.appState.pms.find((item) => String(item.id) === String(pmId));
  const marker = window.appState.pmMapMarkerById[String(pmId)];
  const coordinates = pm && getPMCoordinates(pm);
  const results = document.getElementById("pmMapSearchResults");
  if (results) results.classList.add("hidden");
  if (!pm || !coordinates || !marker) {
    showToast("PM ini belum memiliki koordinat yang valid untuk ditampilkan di peta.", "error");
    return;
  }
  const section = document.getElementById("pmMapSection");
  section?.scrollIntoView({ behavior: "smooth", block: "center" });
  window.appState.pmMap?.setView([coordinates.latitude, coordinates.longitude], Math.max(window.appState.pmMap.getZoom(), 14), { animate: true });
  window.setTimeout(() => marker.openPopup(), 300);
  const input = document.getElementById("pmMapSearch");
  if (input) input.value = `${pm.nama || "PM tanpa nama"} — ${pm.lokasi || "Lokasi belum diisi"}`;
};

window.togglePMMapSize = function () {
  const map = document.getElementById("pmMap");
  const button = document.getElementById("pmMapSizeBtn");
  if (!map || !button) return;
  const expanded = map.dataset.expanded !== "true";
  map.dataset.expanded = String(expanded);
  map.style.height = expanded ? "65vh" : "12rem";
  button.innerHTML = expanded
    ? '<i class="fa-solid fa-down-left-and-up-right-to-center mr-1"></i>Ringkas peta'
    : '<i class="fa-solid fa-up-right-and-down-left-from-center mr-1"></i>Perbesar peta';
  window.setTimeout(() => window.appState.pmMap?.invalidateSize(), 320);
};

function renderPMSummary() {
  const container = document.getElementById("pmSummaryContainer");
  if (!container) return;

  if (!window.appState.pmsLoaded) {
    container.innerHTML = `
      <div class="pm-summary-loading" role="status" aria-live="polite">
        <i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i>
        <span>Memuat porsi, pagu, dan insentif mitra...</span>
      </div>
    `;
    return;
  }

  let porsiBesar = 0;
  let porsiKecil = 0;
  const activePMs = window.appState.pms
    .filter((pm) => (pm.status || "Aktif") === "Aktif");
  activePMs
    .forEach((pm) => {
      if (pm.jenis === "SD") {
        porsiBesar += getPorsiBesarPM(pm);
        porsiKecil += Number(pm.kelas13 || 0);
      } else if (pm.jenis === "B3") {
        porsiBesar += getPorsiBesarPM(pm);
        porsiKecil += Number(pm.balita || 0);
      } else if (["SMP", "SMA"].includes(pm.jenis)) {
        porsiBesar += getPorsiBesarPM(pm);
      } else if (pm.jenis === "TK") {
        porsiKecil += Number(pm.target || 0);
        porsiBesar += getPorsiBesarPM(pm);
      }
    });
  const totalPagu = porsiBesar * 10000 + porsiKecil * 8000;
  const totalSampel = activePMs.reduce((total, pm) => total + getPorsiSampelPM(pm), 0);
  const totalPenerima = activePMs.reduce((total, pm) => total + getPMTotal(pm), 0);
  const totalPorsiInsentif = activePMs
    .reduce((total, pm) => total + getPMTotal(pm) + getPorsiSampelPM(pm), 0);
  const totalPaguOperasional = totalPorsiInsentif * 3000;
  const totalInsentifMitra = totalPorsiInsentif * 2000;

  container.innerHTML = `
    <div class="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm">
      <p class="text-xs font-bold uppercase tracking-wider text-slate-400">Total Porsi PM</p>
      <p class="text-2xl font-extrabold text-violet-600 mt-2">${window.appState.pms.reduce((total, pm) => total + getPMTotal(pm) + getPorsiSampelPM(pm), 0).toLocaleString("id-ID")}</p>
      <p class="text-[11px] text-slate-500 mt-1">Jumlah porsi penerima manfaat termasuk sampel</p>
    </div>
    <div class="bg-white p-5 rounded-2xl border border-pink-200 shadow-sm">
      <p class="text-xs font-bold uppercase tracking-wider text-slate-400">Total Sampel</p>
      <p class="text-2xl font-extrabold text-pink-600 mt-2">${totalSampel.toLocaleString("id-ID")}</p>
      <p class="text-[11px] text-slate-500 mt-1">Porsi sampel dari PM aktif</p>
    </div>
    <div class="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm">
      <p class="text-xs font-bold uppercase tracking-wider text-slate-400">Total Porsi Besar</p>
      <p class="text-2xl font-extrabold text-emerald-600 mt-2">${porsiBesar.toLocaleString("id-ID")}</p>
      <p class="text-[11px] text-slate-500 mt-1">Guru/Tendik, siswa, Bumil/Busui, dan sampel (2 porsi/sekolah; 1 porsi/Posyandu)</p>
    </div>
    <div class="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm">
      <p class="text-xs font-bold uppercase tracking-wider text-slate-400">Total Porsi Kecil</p>
      <p class="text-2xl font-extrabold text-sky-600 mt-2">${porsiKecil.toLocaleString("id-ID")}</p>
      <p class="text-[11px] text-slate-500 mt-1">Balita, TK, SD 1-3</p>
    </div>
    <div class="bg-white p-5 rounded-2xl border border-amber-200 shadow-sm">
      <p class="text-xs font-bold uppercase tracking-wider text-slate-400">Total Pagu Bahan Baku</p>
      <p class="text-2xl font-extrabold text-amber-600 mt-2">Rp ${totalPagu.toLocaleString("id-ID")}</p>
      <p class="text-[11px] text-slate-500 mt-1">Besar Rp10.000/porsi  -  Kecil Rp8.000/porsi</p>
    </div>
    <div class="bg-white p-5 rounded-2xl border border-orange-200 shadow-sm">
      <p class="text-xs font-bold uppercase tracking-wider text-slate-400">Total Pagu Operasional</p>
      <p class="text-2xl font-extrabold text-orange-600 mt-2">Rp ${totalPaguOperasional.toLocaleString("id-ID")}</p>
      <p class="text-[11px] text-slate-500 mt-1">${(totalPenerima + totalSampel).toLocaleString("id-ID")} PM dan sampel dikali Rp3.000</p>
    </div>
    <div class="bg-white p-5 rounded-2xl border border-emerald-200 shadow-sm">
      <p class="text-xs font-bold uppercase tracking-wider text-slate-400">Total Insentif Mitra</p>
      <p class="text-2xl font-extrabold text-emerald-700 mt-2">Rp ${totalInsentifMitra.toLocaleString("id-ID")}</p>
      <p class="text-[11px] text-slate-500 mt-1">${totalPorsiInsentif.toLocaleString("id-ID")} porsi (termasuk sampel) × Rp2.000</p>
    </div>
  `;
  const picIncentiveSummary = getPMSchoolIncentiveSummary();
  const picPeriodLabel = picIncentiveSummary.start && picIncentiveSummary.end
    ? `${formatDateID(picIncentiveSummary.start)} – ${formatDateID(picIncentiveSummary.end)}`
    : "Periode aktif belum diatur";
  container.insertAdjacentHTML("beforeend", `<div class="bg-white p-5 rounded-2xl border border-indigo-200 shadow-sm"><p class="text-xs font-bold uppercase tracking-wider text-slate-400">Total Insentif PIC Sekolah</p><p class="text-2xl font-extrabold text-indigo-700 mt-2">${formatRupiah(picIncentiveSummary.total)}</p><p class="text-[11px] text-slate-500 mt-1">${picIncentiveSummary.days.toLocaleString("id-ID")} hari aktif sekolah · ${picPeriodLabel}</p></div>`);
  const b3KaderSummary = getB3KaderIncentiveSummary();
  const b3PeriodLabel = b3KaderSummary.start && b3KaderSummary.end
    ? `${formatDateID(b3KaderSummary.start)} – ${formatDateID(b3KaderSummary.end)}`
    : "Periode aktif belum diatur";
  container.insertAdjacentHTML("beforeend", `<div class="bg-white p-5 rounded-2xl border border-emerald-200 shadow-sm"><p class="text-xs font-bold uppercase tracking-wider text-slate-400">Total Insentif PIC Kader B3</p><p class="text-2xl font-extrabold text-emerald-700 mt-2">${formatRupiah(b3KaderSummary.total)}</p><p class="text-[11px] text-slate-500 mt-1">${b3KaderSummary.days.toLocaleString("id-ID")} hari aktif · ${b3PeriodLabel}. Tarif per PM: 0–100 Rp60.000, 101–300 Rp150.000, 301+ Rp250.000.</p></div>`);
}

function buildDailyPMSnapshot(pms, date) {
  const pmDetails = pms
    .filter((pm) => (pm.status || "Aktif") === "Aktif")
    .map((pm) => {
      let porsiBesar = 0;
      let porsiKecil = 0;
      if (pm.jenis === "SD") {
        porsiBesar = getPorsiBesarPM(pm);
        porsiKecil = Number(pm.kelas13 || 0);
      } else if (pm.jenis === "B3") {
        porsiBesar = getPorsiBesarPM(pm);
        porsiKecil = Number(pm.balita || 0);
      } else if (["SMP", "SMA"].includes(pm.jenis)) {
        porsiBesar = getPorsiBesarPM(pm);
      } else if (pm.jenis === "TK") {
        porsiBesar = getPorsiBesarPM(pm);
        porsiKecil = Number(pm.target || 0);
      }
      const anakSekolahPorsiBesar =
        pm.jenis === "SD"
          ? Number(pm.kelas46 || 0)
          : ["SMP", "SMA"].includes(pm.jenis)
            ? Number(pm.target || 0)
            : 0;
      const anakSekolahPorsiKecil =
        pm.jenis === "SD"
          ? Number(pm.kelas13 || 0)
          : pm.jenis === "TK"
            ? Number(pm.target || 0)
            : 0;
      const totalPenerima = getPMTotal(pm);
      const jumlahSampel = getPorsiSampelPM(pm);
      const totalPorsiInsentif = totalPenerima + jumlahSampel;
      const emailKader = pm.jenis === "B3" ? normalizeAccountEmail(pm.emailKader || pm.kaderEmail || pm.picEmail) : "";
      return {
        pmId: String(pm.id),
        picEmail: pm.jenis === "B3" ? "" : normalizeAccountEmail(pm.picEmail),
        picEmails: pm.jenis === "B3" ? [] : normalizeAccountEmailList(pm.picEmails?.length ? pm.picEmails : pm.picEmail),
        emailKader,
        nama: pm.nama || "PM tanpa nama",
        jenis: pm.jenis || "PM",
        totalPenerima,
        jumlahSampel,
        totalPorsiInsentif,
        porsiBesar,
        porsiKecil,
        anakSekolahPorsiBesar,
        anakSekolahPorsiKecil,
        guruTendik:
          pm.jenis === "B3" ? 0 : Number(pm.guruTendik || 0),
        ...(pm.jenis === "B3"
          ? {
              balita: Number(pm.balita || 0),
              bumil: Number(pm.bumil || 0),
              busui: Number(pm.busui || 0),
            }
          : {}),
        pagu: porsiBesar * 10000 + porsiKecil * 8000,
        paguOperasional: totalPorsiInsentif * 3000,
        insentifMitra: totalPorsiInsentif * 2000,
        insentifKaderB3: pm.jenis === "B3" ? getB3KaderIncentiveRate(totalPenerima) : 0,
      };
    });
  const porsiBesar = pmDetails.reduce((sum, item) => sum + item.porsiBesar, 0);
  const porsiKecil = pmDetails.reduce((sum, item) => sum + item.porsiKecil, 0);
  const totalPenerima = pmDetails.reduce(
    (sum, item) => sum + item.totalPenerima,
    0,
  );
  const totalSampel = pmDetails.reduce(
    (sum, item) => sum + item.jumlahSampel,
    0,
  );
  const totalPorsiInsentif = pmDetails.reduce(
    (sum, item) => sum + item.totalPorsiInsentif,
    0,
  );
  return {
    date,
    pmCount: pmDetails.length,
    totalPenerima,
    totalSampel,
    porsiBesar,
    porsiKecil,
    totalPagu: porsiBesar * 10000 + porsiKecil * 8000,
    totalPaguOperasional: totalPorsiInsentif * 3000,
    totalInsentifMitra: totalPorsiInsentif * 2000,
    totalInsentifKaderB3: pmDetails.reduce((sum, item) => sum + Number(item.insentifKaderB3 || 0), 0),
    pmDetails,
    updatedAt: new Date().toISOString(),
    updatedBy: normalizeAccountEmail(window.appState.user?.email),
  };
}

async function persistDailyPMSnapshot(date, pms = window.appState.pms) {
  const record = buildDailyPMSnapshot(pms, date);
  await setDoc(doc(db, "pm_daily_history", date), record);
  await persistPMSchoolIncentiveRows(record);
  const records = new Map(
    (window.appState.pmDailyHistory || []).map((item) => [
      String(item.id),
      item,
    ]),
  );
  records.set(date, { id: date, ...record });
  window.appState.pmDailyHistory = [...records.values()];
  window.appState.pmDailyHistoryLoaded = true;
  renderPMHistory();
  renderPMCards();
  updateDashboardProcurementSummary();
  return record;
}

function getPicIncentiveRate(totalPortions) {
  const portions = Number(totalPortions) || 0;
  if (portions > 500) return 50000;
  if (portions >= 100) return 30000;
  return 20000;
}

function getB3KaderIncentiveRate(totalPenerima) {
  const recipients = Number(totalPenerima) || 0;
  if (recipients <= 0) return 0;
  if (recipients <= 100) return 60000;
  if (recipients <= 300) return 150000;
  return 250000;
}

function getActivePMSchoolIncentivePeriod() {
  const config = window.appState.attendanceConfig || {};
  const start = String(config.periodStart || "");
  const end = String(config.periodEnd || "");
  return start && end ? { start, end } : { start: "", end: "" };
}

function getPMSchoolIncentiveSummary(pmId = "") {
  const { start, end } = getActivePMSchoolIncentivePeriod();
  if (!start || !end) return { total: 0, days: 0, start, end };
  const currentPms = new Map((window.appState.pms || []).map((pm) => [String(pm.id), pm]));
  const rows = [];
  for (const record of window.appState.pmDailyHistory || []) {
    const date = String(record.date || record.id || "");
    if (date < start || date > end) continue;
    for (const detail of Array.isArray(record.pmDetails) ? record.pmDetails : []) {
      const id = String(detail.pmId || "");
      if (pmId && id !== String(pmId)) continue;
      if (!pmId && (detail.jenis || currentPms.get(id)?.jenis) === "B3") continue;
      rows.push({ date, id, amount: getPicIncentiveRate(detail.totalPorsiInsentif) });
    }
  }
  const matching = pmId ? rows.filter((row) => row.id === String(pmId)) : rows;
  return {
    total: matching.reduce((sum, row) => sum + row.amount, 0),
    days: new Set(matching.map((row) => `${row.id}|${row.date}`)).size,
    start,
    end,
  };
}

function getB3KaderIncentiveSummary(pmId = "") {
  const { start, end } = getActivePMSchoolIncentivePeriod();
  if (!start || !end) return { total: 0, days: 0, start, end };
  const currentPms = new Map((window.appState.pms || []).map((pm) => [String(pm.id), pm]));
  const rows = [];
  for (const record of window.appState.pmDailyHistory || []) {
    const date = String(record.date || record.id || "");
    if (date < start || date > end) continue;
    for (const detail of Array.isArray(record.pmDetails) ? record.pmDetails : []) {
      const id = String(detail.pmId || "");
      if (pmId && id !== String(pmId)) continue;
      if ((detail.jenis || currentPms.get(id)?.jenis) !== "B3") continue;
      rows.push({ date, id, amount: Number.isFinite(Number(detail.insentifKaderB3))
        ? Number(detail.insentifKaderB3)
        : getB3KaderIncentiveRate(detail.totalPenerima) });
    }
  }
  return {
    total: rows.reduce((sum, row) => sum + row.amount, 0),
    days: new Set(rows.map((row) => `${row.id}|${row.date}`)).size,
    start,
    end,
  };
}

const pmSchoolIncentiveSyncCache = new Set();
async function persistPMSchoolIncentiveRows(record) {
  if (!record?.date || !Array.isArray(record.pmDetails)) return;
  const rows = record.pmDetails.filter((item) => item.jenis !== "B3" && item.picEmail && item.pmId).map((item) => ({
    ...item,
    syncKey: `${record.date}|${item.pmId}|${normalizeAccountEmailList(item.picEmails?.length ? item.picEmails : item.picEmail).join(",")}|${Number(item.totalPorsiInsentif || 0)}|${record.updatedAt || ""}`,
  })).filter((item) => !pmSchoolIncentiveSyncCache.has(item.syncKey));
  if (!rows.length) return;
  try {
    await Promise.all(rows.map((item) => setDoc(
      doc(db, "pm_school_daily", `${record.date}__${String(item.pmId).replaceAll("/", "_")}`),
      {
        date: String(record.date),
        pmId: String(item.pmId),
        pmName: String(item.nama || "PM"),
        picEmail: normalizeAccountEmail(item.picEmail),
        picEmails: normalizeAccountEmailList(item.picEmails?.length ? item.picEmails : item.picEmail),
        totalPenerima: Number(item.totalPenerima || 0),
        jumlahSampel: Number(item.jumlahSampel || 0),
        totalPorsiInsentif: Number(item.totalPorsiInsentif || 0),
        insentifPIC: getPicIncentiveRate(item.totalPorsiInsentif),
        updatedAt: new Date().toISOString(),
      },
      { merge: true },
    )));
    rows.forEach((item) => pmSchoolIncentiveSyncCache.add(item.syncKey));
  } catch (error) {
    console.warn("Simpan rekap insentif PIC gagal:", error);
    throw error;
  }
}

async function syncPMSchoolIncentiveHistory() {
  const config = window.appState.attendanceConfig || {};
  const start = String(config.periodStart || "");
  const end = String(config.periodEnd || "");
  if (!canEditPM() || !window.appState.pmsLoaded || !window.appState.pmDailyHistoryLoaded || !start || !end) return;
  const currentPms = new Map((window.appState.pms || []).map((pm) => [String(pm.id), pm]));
  const records = (window.appState.pmDailyHistory || []).filter((record) => {
    const date = String(record.date || record.id || "");
    return date >= start && date <= end;
  });
  for (const record of records) {
    const details = (Array.isArray(record.pmDetails) ? record.pmDetails : []).filter((item) => item.jenis !== "B3" && currentPms.get(String(item.pmId))?.jenis !== "B3").map((item) => {
      const pm = currentPms.get(String(item.pmId));
      const picEmails = normalizeAccountEmailList(item.picEmails?.length ? item.picEmails : pm?.picEmails?.length ? pm.picEmails : item.picEmail || pm?.picEmail || "");
      return { ...item, picEmails, picEmail: item.picEmail || picEmails[0] || "" };
    });
    try {
      await persistPMSchoolIncentiveRows({ ...record, pmDetails: details });
    } catch (error) {
      console.warn("Sinkronisasi rekap insentif PIC gagal:", error);
      return;
    }
  }
}

window.pmHistoryPage = Math.max(1, Number(window.pmHistoryPage) || 1);
const PM_HISTORY_PAGE_SIZE = 10;

window.setPMHistoryPage = function (page) {
  const requestedPage = Math.max(1, Number(page) || 1);
  window.pmHistoryPage = requestedPage;
  renderPMHistory();
};

function renderPMHistory(error = null) {
  const tbody = document.getElementById("pmHistoryRows");
  if (!tbody) return;
  const pagination = document.getElementById("pmHistoryPagination");
  const hidePagination = () => {
    if (pagination) {
      pagination.innerHTML = "";
      pagination.classList.add("hidden");
    }
  };
  const dateInput = document.getElementById("pmHistoryDate");
  if (dateInput && !dateInput.value) dateInput.value = getLocalDateString();
  if (!window.appState.pmDailyHistoryLoaded) {
    tbody.innerHTML = '<tr><td colspan="10" class="px-5 py-8 text-center text-slate-400"><i class="fa-solid fa-spinner fa-spin mr-2"></i>Memuat riwayat PM...</td></tr>';
    hidePagination();
    return;
  }
  if (error) {
    tbody.innerHTML = '<tr><td colspan="10" class="px-5 py-8 text-center text-rose-600">Riwayat tidak dapat dimuat. Periksa aturan Firestore koleksi pm_daily_history.</td></tr>';
    hidePagination();
    return;
  }
  const records = [...(window.appState.pmDailyHistory || [])].sort((a, b) => String(b.date || b.id).localeCompare(String(a.date || a.id)));
  if (!records.length) {
    tbody.innerHTML = '<tr><td colspan="10" class="px-5 py-8 text-center text-slate-400">Belum ada rekap harian. Simpan data PM atau tekan "Rekap hari ini".</td></tr>';
    hidePagination();
    return;
  }
  const pageCount = Math.max(1, Math.ceil(records.length / PM_HISTORY_PAGE_SIZE));
  window.pmHistoryPage = Math.min(Math.max(1, Number(window.pmHistoryPage) || 1), pageCount);
  const pageStart = (window.pmHistoryPage - 1) * PM_HISTORY_PAGE_SIZE;
  const visibleRecords = records.slice(pageStart, pageStart + PM_HISTORY_PAGE_SIZE);
  tbody.innerHTML = visibleRecords.map((record) => {
    const date = String(record.date || record.id || "");
    const dateLabel = /^\d{4}-\d{2}-\d{2}$/.test(date)
      ? new Date(`${date}T00:00:00`).toLocaleDateString("id-ID", { dateStyle: "long" })
      : date;
    const details = Array.isArray(record.pmDetails) ? record.pmDetails : [];
    const samplesFor = (item) => Number(
      item.jumlahSampel ?? Math.max(0, Number(item.totalPorsiInsentif || item.totalPenerima || 0) - Number(item.totalPenerima || 0)),
    );
    const totalSamples = Number(record.totalSampel ?? details.reduce((sum, item) => sum + samplesFor(item), 0));
    const totalOperationalBudget = Number(record.totalPaguOperasional ?? (Number(record.totalPenerima || 0) + totalSamples) * 3000);
    const detailMarkup = details.length
      ? `<details class="mt-1"><summary class="cursor-pointer text-[10px] font-semibold text-sky-700">Lihat rincian PM</summary><div class="mt-2 space-y-1">${details.map((item) => `<div class="flex flex-wrap justify-between gap-x-4 gap-y-1 rounded-lg bg-slate-50 px-2 py-1.5"><span>${escapeHtml(item.nama)} | ${escapeHtml(item.jenis)} | ${Number(item.totalPenerima || 0).toLocaleString("id-ID")} penerima | ${samplesFor(item).toLocaleString("id-ID")} sampel</span><span>Pagu bahan baku ${formatRupiah(item.pagu)} | Operasional ${formatRupiah(item.paguOperasional ?? ((Number(item.totalPenerima || 0) + samplesFor(item)) * 3000))} | Insentif ${formatRupiah(item.insentifMitra)}</span></div>`).join("")}</div></details>`
      : "";
    const deleteButton = canEditPM()
      ? `<button type="button" onclick="deleteDailyPMSnapshot('${escapeHtml(date)}')" title="Hapus rekap ini" aria-label="Hapus rekap ${escapeHtml(dateLabel)}" class="rounded-lg bg-rose-50 px-2.5 py-2 text-rose-700 hover:bg-rose-100"><i class="fa-solid fa-trash-can"></i></button>`
      : "?";
    return `<tr class="border-t border-slate-100 align-top"><td class="px-5 py-3 font-semibold text-slate-700">${escapeHtml(dateLabel)}${detailMarkup}</td><td class="px-5 py-3 text-right">${Number(record.pmCount || 0).toLocaleString("id-ID")}</td><td class="px-5 py-3 text-right font-semibold">${Number(record.totalPenerima || 0).toLocaleString("id-ID")}</td><td class="px-5 py-3 text-right font-semibold text-violet-700">${totalSamples.toLocaleString("id-ID")}</td><td class="px-5 py-3 text-right">${Number(record.porsiBesar || 0).toLocaleString("id-ID")}</td><td class="px-5 py-3 text-right">${Number(record.porsiKecil || 0).toLocaleString("id-ID")}</td><td class="px-5 py-3 text-right font-semibold text-amber-700">${formatRupiah(record.totalPagu || 0)}</td><td class="px-5 py-3 text-right font-semibold text-orange-700">${formatRupiah(totalOperationalBudget)}</td><td class="px-5 py-3 text-right font-semibold text-emerald-700">${formatRupiah(record.totalInsentifMitra || 0)}</td><td class="px-5 py-3 text-right">${deleteButton}</td></tr>`;
  }).join("");
  if (pagination) {
    const firstRecord = pageStart + 1;
    const lastRecord = Math.min(pageStart + PM_HISTORY_PAGE_SIZE, records.length);
    const pageButton = (page, label, active = false, disabled = false, ariaLabel = label) => `<button type="button" onclick="setPMHistoryPage(${page})" aria-label="${escapeHtml(ariaLabel)}" ${active ? 'aria-current="page"' : ""} ${disabled ? "disabled" : ""} class="min-h-9 min-w-9 rounded-lg border px-3 text-xs font-semibold transition ${active ? "border-sky-600 bg-sky-600 text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"} disabled:cursor-not-allowed disabled:opacity-40">${label}</button>`;
    const pageButtons = [];
    const windowStart = Math.max(1, Math.min(window.pmHistoryPage - 2, pageCount - 4));
    const windowEnd = Math.min(pageCount, windowStart + 4);
    for (let page = windowStart; page <= windowEnd; page += 1) pageButtons.push(pageButton(page, page, page === window.pmHistoryPage, false, `Halaman ${page}`));
    pagination.innerHTML = `<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><p class="text-[11px] text-slate-500">Menampilkan <span class="font-semibold text-slate-700">${firstRecord}–${lastRecord}</span> dari <span class="font-semibold text-slate-700">${records.length}</span> rekap</p><nav class="flex items-center justify-center gap-1.5" aria-label="Pagination riwayat PM">${pageButton(window.pmHistoryPage - 1, '<i class="fa-solid fa-chevron-left"></i>', false, window.pmHistoryPage === 1, "Halaman sebelumnya")}${pageButtons.join("")}${pageButton(window.pmHistoryPage + 1, '<i class="fa-solid fa-chevron-right"></i>', false, window.pmHistoryPage === pageCount, "Halaman berikutnya")}</nav></div>`;
    pagination.classList.remove("hidden");
  }
}

window.deleteDailyPMSnapshot = async function (date) {
  if (!canEditPM()) return showToast("Role Anda tidak dapat menghapus rekap PM", "error");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) return showToast("Tanggal rekap tidak valid", "error");
  const record = (window.appState.pmDailyHistory || []).find((item) => String(item.date || item.id) === String(date));
  if (!record) return showToast("Rekap PM tidak ditemukan", "error");
  const dateLabel = new Date(`${date}T00:00:00`).toLocaleDateString("id-ID", { dateStyle: "long" });
  window.appState.pendingDelete = {
    type: "pm_rekap",
    id: String(record.id || date),
    date,
    name: `Rekap PM tanggal ${dateLabel}`,
  };
  const text = document.getElementById("pmRekapDeleteText");
  if (text) text.textContent = `Rekap PM tanggal ${dateLabel} akan dihapus permanen beserta datanya.`;
  const modal = document.getElementById("pmRekapDeleteModal");
  modal?.classList.remove("hidden");
  modal?.classList.add("flex");
};

window.closePMRekapDeleteModal = function () {
  const modal = document.getElementById("pmRekapDeleteModal");
  modal?.classList.add("hidden");
  modal?.classList.remove("flex");
  if (window.appState.pendingDelete?.type === "pm_rekap")
    window.appState.pendingDelete = null;
};

window.closePMRekapDeleteSuccessModal = function () {
  const modal = document.getElementById("pmRekapDeleteSuccessModal");
  modal?.classList.add("hidden");
  modal?.classList.remove("flex");
};

window.executePMRekapDelete = async function () {
  const pending = window.appState.pendingDelete;
  if (!pending || pending.type !== "pm_rekap") return;
  const button = document.getElementById("pmRekapDeleteButton");
  setButtonLoading(button, true, "Menghapus...");
  try {
    await deleteDoc(doc(db, "pm_daily_history", String(pending.id)));
    const recap = (window.appState.pmDailyHistory || []).find((item) => String(item.id || item.date) === String(pending.id));
    await Promise.all((Array.isArray(recap?.pmDetails) ? recap.pmDetails : []).map((item) =>
      deleteDoc(doc(db, "pm_school_daily", `${String(pending.id)}__${String(item.pmId || "").replaceAll("/", "_")}`)),
    ));
    window.appState.pmDailyHistory = (window.appState.pmDailyHistory || []).filter(
      (item) => String(item.id || item.date) !== String(pending.id),
    );
    renderPMCards();
    renderPMHistory();
    window.appState.pendingDelete = null;
    const confirmModal = document.getElementById("pmRekapDeleteModal");
    confirmModal?.classList.add("hidden");
    confirmModal?.classList.remove("flex");
    const successText = document.getElementById("pmRekapDeleteSuccessText");
    if (successText) successText.textContent = `${pending.name} berhasil dihapus dari riwayat.`;
    const successModal = document.getElementById("pmRekapDeleteSuccessModal");
    successModal?.classList.remove("hidden");
    successModal?.classList.add("flex");
  } catch (deleteError) {
    showToast(deleteError.message || "Rekap PM harian gagal dihapus", "error");
  } finally {
    setButtonLoading(button, false);
  }
};
window.saveDailyPMSnapshot = async function () {
  if (!canEditPM()) return showToast("Role Anda hanya dapat melihat data penerima manfaat", "error");
  const date =
    document.getElementById("pmHistoryDate")?.value || getLocalDateString();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date))
    return showToast("Pilih tanggal rekap yang valid.", "error");
  if (!window.appState.pmsLoaded)
    return showToast("Data PM masih dimuat. Coba lagi sebentar.", "info");
  const button = document.querySelector(
    'button[onclick="saveDailyPMSnapshot()"]',
  );
  setButtonLoading(button, true, "Merekam...");
  try {
    await persistDailyPMSnapshot(date);
    showToast(
      `Rekap PM tanggal ${new Date(`${date}T00:00:00`).toLocaleDateString("id-ID", { dateStyle: "long" })} berhasil disimpan.`,
      "success",
    );
  } catch (error) {
    showToast(`Rekap gagal disimpan: ${error.message}`, "error");
  } finally {
    setButtonLoading(button, false);
  }
};

window.updatePMDeactivationNoteVisibility = updatePMDeactivationNoteVisibility;

window.togglePMStatus = async function (id) {
  if (!canEditPM()) return showToast("Role Anda hanya dapat melihat data penerima manfaat", "error");
  const pm = window.appState.pms.find((item) => String(item.id) === String(id));
  if (!pm) return;
  const isActive = (pm.status || "Aktif") === "Aktif";
  let updatedPM;
  if (isActive) {
    const note = await showPromptModal(`Tuliskan alasan menonaktifkan ${pm.nama || "PM"}.`, "Catatan penonaktifan", true);
    if (note === null) return;
    if (!note.trim()) {
      showToast("Catatan penonaktifan wajib diisi", "error");
      return;
    }
    updatedPM = {
      ...pm,
      status: "Nonaktif",
      catatanNonaktif: note.trim(),
      dinonaktifkanPada: new Date().toISOString(),
    };
  } else {
    updatedPM = {
      ...pm,
      status: "Aktif",
      catatanNonaktif: "",
      dinonaktifkanPada: "",
    };
  }
  try {
    await setDoc(doc(db, "pms", String(pm.id)), updatedPM);
    window.appState.pms = window.appState.pms.map((item) =>
      String(item.id) === String(pm.id) ? updatedPM : item,
    );
    let historySaved = false;
    try {
      await persistDailyPMSnapshot(
        document.getElementById("pmHistoryDate")?.value || getLocalDateString(),
      );
      historySaved = true;
    } catch (historyError) {
      console.warn("PM status saved, but daily recap failed:", historyError);
    }
    renderPMCards();
    updateDashboardMetrics();
    showToast(
      historySaved
        ? isActive
          ? "PM dinonaktifkan dan rekap harian diperbarui"
          : "PM diaktifkan kembali dan rekap harian diperbarui"
        : "Status PM tersimpan, tetapi rekap hariannya gagal diperbarui",
      historySaved ? "success" : "error",
    );
  } catch (error) {
    showToast(error.message || "Status PM gagal disimpan", "error");
  }
};

window.renderPMPicEmailChips = function (value = "") {
  const input = document.getElementById("inputPicEmailPM");
  const container = document.getElementById("pmPicEmailChips");
  const status = document.getElementById("pmPicEmailStatus");
  if (!input || !container) return;
  const emails = normalizeAccountEmailList(value);
  input.value = emails.join(", ");
  container.innerHTML = emails.map((email) => `<span class="inline-flex max-w-full items-center gap-1.5 rounded-full border border-sky-100 bg-sky-50 py-1 pl-2.5 pr-1.5 text-[11px] font-semibold text-slate-700"><i class="fa-solid fa-envelope text-[10px] text-sky-600"></i><span class="max-w-[220px] truncate">${escapeHtml(email)}</span><span class="pm-pic-email-badge ml-0.5 rounded-full bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold text-slate-500" data-email="${escapeHtml(email)}">Memeriksa...</span><button type="button" onclick="removePMPicEmail(this.dataset.email)" data-email="${escapeHtml(email)}" class="ml-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-white hover:text-rose-600" aria-label="Hapus ${escapeHtml(email)}"><i class="fa-solid fa-xmark"></i></button></span>`).join("");
  if (status) status.textContent = emails.length ? `${emails.length} email PIC ditambahkan.` : "Belum ada email PIC ditambahkan.";
  emails.forEach(async (email) => {
    const badge = [...container.querySelectorAll(".pm-pic-email-badge")].find((item) => item.dataset.email === email);
    if (!badge) return;
    try {
      const snapshot = await getDoc(doc(db, "app_users", email));
      if (!badge.isConnected) return;
      if (!snapshot.exists()) {
        badge.textContent = "Akun baru";
        badge.className = "pm-pic-email-badge ml-0.5 rounded-full bg-sky-100 px-1.5 py-0.5 text-[9px] font-semibold text-sky-700";
      } else if (snapshot.data().role === USER_ROLES.SCHOOL_PIC && snapshot.data().active !== false) {
        badge.textContent = "PIC aktif";
        badge.className = "pm-pic-email-badge ml-0.5 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-700";
      } else {
        badge.textContent = "Akun terdaftar";
        badge.className = "pm-pic-email-badge ml-0.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] font-semibold text-amber-700";
      }
    } catch {
      if (!badge.isConnected) return;
      badge.textContent = "Status tidak tersedia";
      badge.className = "pm-pic-email-badge ml-0.5 rounded-full bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold text-slate-500";
    }
  });
};

window.addPMPicEmail = function () {
  const draft = document.getElementById("pmPicEmailDraft");
  const status = document.getElementById("pmPicEmailStatus");
  const entries = String(draft?.value || "").split(/[;,\n\r]+/).map(normalizeAccountEmail).filter(Boolean);
  if (!entries.length) return draft?.focus();
  const invalid = entries.filter((email) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
  if (invalid.length) {
    if (status) status.textContent = `Format email belum valid: ${invalid.join(", ")}`;
    status?.classList.add("text-rose-600");
    return;
  }
  const current = normalizeAccountEmailList(document.getElementById("inputPicEmailPM")?.value || "");
  const duplicates = entries.filter((email) => current.includes(email));
  const combined = [...current, ...entries.filter((email) => !current.includes(email))];
  window.renderPMPicEmailChips(combined);
  if (duplicates.length && status) status.textContent = `Email sudah ada: ${duplicates.join(", ")}`;
  status?.classList.remove("text-rose-600");
  if (draft) { draft.value = ""; draft.focus(); }
};

window.removePMPicEmail = function (email) {
  const current = normalizeAccountEmailList(document.getElementById("inputPicEmailPM")?.value || "");
  window.renderPMPicEmailChips(current.filter((item) => item !== normalizeAccountEmail(email)));
};

function updatePMEmailFieldVisibility() {
  const isB3 = document.getElementById("inputJenisPM")?.value === "B3";
  const picWrap = document.getElementById("pmPicEmailWrap");
  const kaderWrap = document.getElementById("pmKaderEmailWrap");
  const picInput = document.getElementById("inputPicEmailPM");
  const kaderInput = document.getElementById("inputKaderEmailPM");
  const picDraft = document.getElementById("pmPicEmailDraft");
  const picAddButton = document.getElementById("pmPicEmailAddBtn");
  picWrap?.classList.toggle("hidden", isB3);
  kaderWrap?.classList.toggle("hidden", !isB3);
  if (picInput) picInput.disabled = isB3;
  if (picDraft) picDraft.disabled = isB3;
  if (picAddButton) picAddButton.disabled = isB3;
  if (kaderInput) {
    kaderInput.disabled = !isB3;
    kaderInput.required = isB3;
  }
}

document.getElementById("pmPicEmailAddBtn")?.addEventListener("click", window.addPMPicEmail);
document.getElementById("pmPicEmailDraft")?.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === "," || event.key === ";") {
    event.preventDefault();
    window.addPMPicEmail();
  }
});
document.getElementById("pmPicEmailDraft")?.addEventListener("input", (event) => {
  if (/[;,\n\r]/.test(event.currentTarget.value)) window.addPMPicEmail();
});

window.openModalPM = function () {
  if (!canEditPM()) return showToast("Role Anda hanya dapat melihat data penerima manfaat", "error");
  const form = document.getElementById("formPM");
  if (!form) return;
  form.reset();
  document.getElementById("inputPMId").value = "";
  window.renderPMPicEmailChips("");
  document.getElementById("inputKaderEmailPM").value = "";
  renderPMDriverOptions("");
  document.getElementById("inputCatatanNonaktifPM").value = "";
  document.getElementById("modalPMTitle").innerText = "Tambah Penerima Manfaat";
  renderPMTargetFields();
  document.getElementById("modalPM").classList.remove("hidden");
};

function updatePMDeactivationNoteVisibility() {
  const status = document.getElementById("inputStatusPM")?.value;
  const wrap = document.getElementById("pmDeactivationNoteWrap");
  wrap?.classList.toggle("hidden", status !== "Nonaktif");
}

function getPMDriverProfiles() {
  const profiles = new Map();
  (window.appState.drivers || []).forEach((driver) => {
    const email = normalizeAccountEmail(driver.email || driver.id);
    if (!email || driver.active === false) return;
    profiles.set(email, { ...driver, id: email, email });
  });
  (window.appState.attendanceDrivers || []).forEach((person) => {
    const email = normalizeAccountEmail(person.email || person.id);
    if (!email || person.active === false) return;
    const existing = profiles.get(email) || {};
    profiles.set(email, {
      ...person,
      ...existing,
      id: email,
      email,
      name: person.name || existing.name || email,
      phone: existing.phone || person.phone || "",
      platNomor: existing.platNomor || person.platNomor || "",
    });
  });
  return [...profiles.values()].sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "id"));
}

function renderPMDriverOptions(selectedId = null) {
  const select = document.getElementById("inputDriverPM");
  if (!select) return;
  const selected = selectedId === null ? select.value : String(selectedId || "");
  const drivers = getPMDriverProfiles();
  select.innerHTML = `<option value="">${window.appState.driversLoaded ? (drivers.length ? "Pilih driver terdaftar" : "Belum ada driver terdaftar") : "Memuat driver..."}</option>${drivers.map((driver) => `<option value="${escapeHtml(driver.id)}">${escapeHtml(driver.name || driver.email)} · ${escapeHtml(driver.platNomor)}</option>`).join("")}`;
  if (drivers.some((driver) => String(driver.id) === selected)) select.value = selected;
  updateSelectedPMDriver();
}

window.updateSelectedPMDriver = function () {
  const selectedId = document.getElementById("inputDriverPM")?.value || "";
  const driver = getPMDriverProfiles().find((item) => String(item.id) === selectedId);
  const phone = document.getElementById("inputDriverPhonePM");
  const plate = document.getElementById("inputPlatPM");
  const status = document.getElementById("pmDriverStatus");
  if (phone) phone.value = driver?.phone || "";
  if (plate) plate.value = driver?.platNomor || "";
  if (status) status.textContent = driver
    ? `${driver.name || driver.email} dipilih · ${driver.platNomor}`
    : window.appState.driversError || "Pilih driver terdaftar untuk menghubungkan PM ke kendaraan.";
};

function getPMDriverAssignments(driver) {
  const driverEmail = normalizeAccountEmail(driver.email || driver.id);
  const driverName = String(driver.name || "").trim().toLowerCase();
  const driverPlate = String(driver.platNomor || "").trim().toUpperCase();
  return (window.appState.pms || []).filter((pm) => (pm.status || "Aktif") === "Aktif" && (
    normalizeAccountEmail(pm.driverId || pm.driverEmail || "") === driverEmail ||
    (driverName && String(pm.driver || "").trim().toLowerCase() === driverName) ||
    (driverPlate && String(pm.platNomor || "").trim().toUpperCase() === driverPlate)
  ));
}

function renderDriverDistributionDashboard() {
  const panel = document.getElementById("driverDistributionPanel");
  const container = document.getElementById("driverDistributionList");
  if (!panel || !container) return;
  if (!isAdminRole()) { panel.classList.add("hidden"); return; }
  panel.classList.remove("hidden");
  if (!window.appState.driversLoaded) return;
  if (window.appState.driversError) {
    container.innerHTML = `<p class="rounded-xl bg-rose-50 p-4 text-xs text-rose-700">${escapeHtml(window.appState.driversError)}</p>`;
    return;
  }
  const drivers = getPMDriverProfiles();
  if (!drivers.length) {
    container.innerHTML = '<p class="rounded-xl bg-slate-50 p-4 text-xs text-slate-500 sm:col-span-2 lg:col-span-3">Belum ada akun ber-role Driver. Tambahkan driver di menu Pengguna.</p>';
    return;
  }
  container.innerHTML = drivers.map((driver) => {
    const pms = getPMDriverAssignments(driver);
    const portions = pms.reduce((sum, pm) => sum + getPMTotal(pm) + getPorsiSampelPM(pm), 0);
    return `<button type="button" onclick="openDriverDistribution(decodeURIComponent('${encodeURIComponent(String(driver.id))}'))" class="group rounded-2xl border border-slate-200 bg-gradient-to-br from-white to-sky-50/70 p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-sky-200 hover:shadow-md"><div class="flex items-start justify-between gap-3"><span class="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-100 text-sky-700"><i class="fa-solid fa-truck"></i></span><i class="fa-solid fa-arrow-up-right-from-square mt-1 text-xs text-slate-400 group-hover:text-sky-600"></i></div><strong class="mt-3 block text-sm text-slate-800">${escapeHtml(driver.name || driver.email || "Driver")}</strong><span class="mt-1 block text-xs font-bold tracking-wide text-sky-700">${escapeHtml(driver.platNomor || "Plat belum diisi")}</span><div class="mt-3 flex items-end justify-between gap-2"><span class="text-[11px] text-slate-500">${pms.length} tujuan</span><strong class="text-sm text-slate-800">${portions.toLocaleString("id-ID")} porsi</strong></div></button>`;
  }).join("");
}

window.openDriverDistribution = function (driverId, dateValue = getLocalDateString()) {
  const driver = getPMDriverProfiles().find((item) => String(item.id) === String(driverId));
  if (!driver) return;
  const selectedDate = /^\d{4}-\d{2}-\d{2}$/.test(String(dateValue)) ? String(dateValue) : getLocalDateString();
  const pms = getPMDriverAssignments(driver);
  const total = pms.reduce((sum, pm) => sum + getPMTotal(pm) + getPorsiSampelPM(pm), 0);
  let modal = document.getElementById("driverDistributionModal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "driverDistributionModal";
    modal.className = "fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-sm";
    modal.onclick = (event) => { if (event.target === modal) modal.remove(); };
    document.body.appendChild(modal);
  }
  modal.dataset.driverId = String(driver.id);
  modal.dataset.date = selectedDate;
  const rows = pms.length ? pms.map((pm) => {
    const portions = getPMTotal(pm) + getPorsiSampelPM(pm);
    const coordinates = getPMCoordinates(pm);
    const mapUrl = coordinates ? `https://www.google.com/maps?q=${coordinates.latitude},${coordinates.longitude}` : "";
    const delivery = (window.appState.schoolDeliveryRecords || []).find((record) => record.date === selectedDate && String(record.pmId) === String(pm.id) && getSchoolDeliveryFileId(record));
    const deliveryStatus = delivery
      ? `<span class="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-800"><i class="fa-solid fa-circle-check"></i>Selesai</span>`
      : `<span class="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-800"><i class="fa-regular fa-clock"></i>Menunggu berita acara</span>`;
    const deliveryFileId = delivery ? getSchoolDeliveryFileId(delivery) : "";
    const deliveryFileName = String(delivery?.driveFileName || `Berita acara ${pm.nama || "PM"}`);
    return `<article class="rounded-xl border border-slate-200 bg-slate-50 p-4"><div class="flex flex-wrap items-start justify-between gap-3"><div><h3 class="font-bold text-slate-800">${escapeHtml(pm.nama || "PM tanpa nama")}</h3><p class="mt-1 text-xs text-slate-500">${escapeHtml(pm.jenis || "PM")} · ${escapeHtml(pm.lokasi || "Lokasi belum diisi")}</p></div><div class="flex flex-col items-end gap-2"><strong class="rounded-lg bg-sky-100 px-3 py-1.5 text-sm text-sky-800">${portions.toLocaleString("id-ID")} porsi</strong>${deliveryStatus}</div></div><div class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">${mapUrl ? `<a href="${mapUrl}" target="_blank" rel="noopener noreferrer" class="inline-flex text-xs font-semibold text-sky-700 hover:underline"><i class="fa-solid fa-location-dot mr-1"></i>Buka lokasi</a>` : ""}${deliveryFileId ? `<button type="button" onclick="openSchoolDeliveryEvidence(decodeURIComponent('${encodeURIComponent(deliveryFileId)}'), decodeURIComponent('${encodeURIComponent(deliveryFileName)}'))" class="inline-flex text-xs font-semibold text-emerald-700 hover:underline"><i class="fa-regular fa-image mr-1"></i>Lihat berita acara</button><span class="text-[10px] text-slate-400">Diunggah ${escapeHtml(delivery.completedByName || "")}</span>` : ""}</div></article>`;
  }).join("") : '<p class="rounded-xl bg-slate-50 p-5 text-center text-sm text-slate-500">Driver ini belum memiliki PM tujuan aktif.</p>';
  const completedCount = pms.filter((pm) => (window.appState.schoolDeliveryRecords || []).some((record) => record.date === selectedDate && String(record.pmId) === String(pm.id) && getSchoolDeliveryFileId(record))).length;
  const dateStatus = window.appState.schoolDeliveryRecordsError
    ? `<p class="mt-2 text-[11px] text-rose-700">${escapeHtml(window.appState.schoolDeliveryRecordsError)}</p>`
    : `<p class="mt-2 text-[11px] text-slate-500">${completedCount} dari ${pms.length} tujuan selesai · unggah berita acara menandai tujuan selesai untuk tanggal ini.</p>`;
  modal.innerHTML = `<section class="max-h-[88vh] w-full max-w-2xl overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl" role="dialog" aria-modal="true"><header class="flex items-start justify-between gap-4 border-b border-slate-100 p-5"><div><p class="text-xs font-semibold text-sky-700">Distribusi Driver</p><h2 class="mt-1 text-lg font-bold text-slate-900">${escapeHtml(driver.name || driver.email || "Driver")}</h2><p class="mt-1 text-xs text-slate-500">${escapeHtml(driver.platNomor || "Plat belum diisi")} · ${escapeHtml(driver.phone || "Nomor telepon belum diisi")}</p></div><button type="button" onclick="document.getElementById('driverDistributionModal')?.remove()" class="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-500 transition hover:bg-slate-200" aria-label="Tutup"><i class="fa-solid fa-xmark"></i></button></header><div class="grid grid-cols-2 gap-3 border-b border-slate-100 p-5"><div class="rounded-xl bg-sky-50 p-3"><span class="text-[10px] font-bold uppercase text-sky-700">Tujuan</span><strong class="mt-1 block text-xl text-slate-900">${pms.length}</strong></div><div class="rounded-xl bg-emerald-50 p-3"><span class="text-[10px] font-bold uppercase text-emerald-700">Total porsi termasuk sampel</span><strong class="mt-1 block text-xl text-slate-900">${total.toLocaleString("id-ID")}</strong></div></div><div class="border-b border-slate-100 bg-white px-5 py-3"><label class="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-700"><span>Status berita acara per tanggal</span><input aria-label="Tanggal status berita acara" type="date" value="${selectedDate}" onchange="openDriverDistribution(decodeURIComponent('${encodeURIComponent(String(driver.id))}'), this.value)" class="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs" /></label>${dateStatus}</div><div class="max-h-[48vh] space-y-3 overflow-y-auto p-5">${rows}</div></section>`;
};

window.renderSchoolDeliveryHistory = function (resetPage = false) {
  const panel = document.getElementById("distributionHistoryPanel");
  const list = document.getElementById("distributionHistoryList");
  if (!panel || !list) return;
  if (resetPage) window.appState.schoolDeliveryHistoryPage = 1;
  const query = String(document.getElementById("distributionHistorySearch")?.value || "").trim().toLocaleLowerCase("id-ID");
  const dateInput = document.getElementById("distributionHistoryDate");
  if (dateInput && dateInput.dataset.initialized !== "true") {
    if (!dateInput.value) dateInput.value = getLocalDateString();
    dateInput.dataset.initialized = "true";
  }
  const date = String(dateInput?.value || "");
  const status = String(document.getElementById("distributionHistoryStatus")?.value || "all");
  if (!window.appState.schoolDeliveryRecordsLoaded || !window.appState.pmDailyHistoryLoaded) {
    ["distributionHistoryTotalCount", "distributionHistoryCompleteCount", "distributionHistoryPendingCount"].forEach((id) => {
      const node = document.getElementById(id);
      if (node) node.textContent = "…";
    });
    list.innerHTML = '<div class="flex min-h-40 flex-col items-center justify-center gap-3 p-6 text-center" role="status" aria-live="polite"><span class="h-9 w-9 animate-spin rounded-full border-[3px] border-sky-100 border-t-sky-600"></span><span class="text-xs font-semibold text-slate-500">Memuat riwayat distribusi...</span></div>';
    document.getElementById("distributionHistoryPagination")?.classList.add("hidden");
    return;
  }
  if (window.appState.schoolDeliveryRecordsError || window.appState.pmDailyHistoryError) {
    const message = window.appState.schoolDeliveryRecordsError || window.appState.pmDailyHistoryError;
    list.innerHTML = `<div class="m-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700">${escapeHtml(message)} Status berita acara belum dapat dipastikan.</div>`;
    document.getElementById("distributionHistoryPagination")?.classList.add("hidden");
    return;
  }
  const storedRecords = [...(window.appState.schoolDeliveryRecords || [])];
  const recordsForDate = date && window.appState.pmDailyHistoryLoaded
    ? (() => {
      const recapItems = getAdminBeritaAcaraSnapshotItems(date);
      if (!recapItems.length) return storedRecords.filter((record) => record.date === date);
      const uploadedByPm = new Map(storedRecords
        .filter((record) => record.date === date && getSchoolDeliveryFileId(record))
        .map((record) => [String(record.pmId), record]));
      return recapItems.map((item) => ({
        ...(uploadedByPm.get(String(item.pmId)) || {}),
        date,
        pmId: item.pmId,
        pmName: item.nama || "PM tanpa nama",
        jenis: item.jenis || "PM",
        totalPenerima: Number(item.totalPenerima || 0),
        jumlahSampel: Number(item.jumlahSampel || 0),
        _fromDailyRecap: true,
      }));
    })()
    : storedRecords;
  const all = recordsForDate
    .filter((record) => !date || record.date === date)
    .filter((record) => status === "all" || (status === "completed" ? Boolean(getSchoolDeliveryFileId(record)) : !getSchoolDeliveryFileId(record)))
    .filter((record) => !query || [record.pmName, record.jenis, record.driverName, record.completedByName, record.completedByEmail, record.driveFileName].some((value) => String(value || "").toLocaleLowerCase("id-ID").includes(query)))
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")) || String(b.completedAt || "").localeCompare(String(a.completedAt || "")));
  const completeCount = all.filter((record) => Boolean(getSchoolDeliveryFileId(record))).length;
  const pendingCount = all.length - completeCount;
  const completeLabel = document.getElementById("distributionHistoryCompleteCount");
  const totalLabel = document.getElementById("distributionHistoryTotalCount");
  const pendingLabel = document.getElementById("distributionHistoryPendingCount");
  if (completeLabel) completeLabel.textContent = completeCount.toLocaleString("id-ID");
  if (totalLabel) totalLabel.textContent = all.length.toLocaleString("id-ID");
  if (pendingLabel) pendingLabel.textContent = pendingCount.toLocaleString("id-ID");
  if (!all.length) {
    list.innerHTML = `<div class="p-10 text-center"><span class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400"><i class="fa-solid fa-box-open"></i></span><p class="mt-3 text-sm font-bold text-slate-700">Belum ada distribusi untuk ditampilkan</p><p class="mt-1 text-xs text-slate-500">${query || date || status !== "all" ? "Tidak ada tujuan yang cocok dengan pencarian dan filter ini." : "Riwayat distribusi akan tampil setelah rekap PM atau foto berita acara tersimpan."}</p></div>`;
    document.getElementById("distributionHistoryPagination")?.classList.add("hidden");
    return;
  }
  const pageSize = 10;
  const pageCount = Math.max(1, Math.ceil(all.length / pageSize));
  window.appState.schoolDeliveryHistoryPage = Math.min(Math.max(1, Number(window.appState.schoolDeliveryHistoryPage) || 1), pageCount);
  const start = (window.appState.schoolDeliveryHistoryPage - 1) * pageSize;
  const visible = all.slice(start, start + pageSize);
  list.innerHTML = visible.map((record) => {
    const completedAt = record.completedAt ? new Date(record.completedAt) : null;
    const completedTime = completedAt && !Number.isNaN(completedAt.getTime())
      ? completedAt.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })
      : "";
    const fileId = getSchoolDeliveryFileId(record);
    const fileUrl = fileId ? String(record.driveFileUrl || `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view`) : "";
    const photoAction = fileId
      ? `<button type="button" onclick="openSchoolDeliveryEvidence(decodeURIComponent('${encodeURIComponent(fileId)}'), decodeURIComponent('${encodeURIComponent(String(record.driveFileName || "Foto berita acara"))}'))" class="inline-flex items-center gap-2 rounded-xl bg-sky-700 px-3 py-2.5 text-xs font-bold text-white transition hover:bg-sky-800"><i class="fa-regular fa-image"></i>Lihat foto bukti</button><a href="${escapeHtml(fileUrl)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"><i class="fa-brands fa-google-drive"></i>Drive</a>`
      : '<span class="text-xs text-amber-700">Foto bukti belum tersedia</span>';
    const portionCount = Number(record.totalPenerima || 0) + Number(record.jumlahSampel || 0);
    return `<article class="grid gap-4 rounded-2xl border ${fileId ? "border-emerald-100" : "border-amber-200"} bg-white p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"><div class="flex min-w-0 items-start gap-3"><span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${fileId ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}"><i class="fa-solid ${fileId ? "fa-circle-check" : "fa-clock"}"></i></span><div class="min-w-0"><div class="flex flex-wrap items-center gap-2"><h3 class="truncate text-sm font-bold text-slate-900">${escapeHtml(record.pmName || "PM tanpa nama")}</h3><span class="rounded-full ${fileId ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"} px-2 py-1 text-[10px] font-bold">${fileId ? "Sudah ada bukti" : "Belum ada bukti"}</span><span class="text-[9px] font-semibold uppercase tracking-wide text-slate-400">${escapeHtml(record.jenis || "PM")}</span></div><p class="mt-1 text-xs text-slate-500">${escapeHtml(formatDateID(record.date || ""))}${completedTime ? ` · ${completedTime}` : ""}${record.driverName ? ` · Driver ${escapeHtml(record.driverName)}` : ""}</p>${portionCount ? `<p class="mt-1 text-[11px] text-slate-500">${Number(record.totalPenerima || 0).toLocaleString("id-ID")} penerima · ${Number(record.jumlahSampel || 0).toLocaleString("id-ID")} sampel · ${portionCount.toLocaleString("id-ID")} porsi</p>` : ""}${fileId ? `<p class="mt-1 text-[11px] text-slate-500">Diunggah oleh ${escapeHtml(record.completedByName || record.completedByEmail || "Pengguna")}</p><p class="mt-1 truncate text-[10px] text-slate-400">${escapeHtml(record.driveFileName || "")}</p>` : "<p class=\"mt-1 text-[11px] text-amber-700\">Foto berita acara belum diunggah untuk tanggal ini.</p>"}</div></div><div class="flex flex-wrap items-center gap-2 sm:justify-end">${photoAction}</div></article>`;
  }).join("");
  const pagination = document.getElementById("distributionHistoryPagination");
  if (pagination) {
    pagination.classList.toggle("hidden", all.length <= pageSize);
    pagination.classList.toggle("flex", all.length > pageSize);
    pagination.innerHTML = `<span class="text-[11px] text-slate-500">Menampilkan ${start + 1}–${Math.min(start + pageSize, all.length)} dari ${all.length.toLocaleString("id-ID")}</span><div class="flex items-center gap-2"><button type="button" onclick="changeSchoolDeliveryHistoryPage(-1)" ${window.appState.schoolDeliveryHistoryPage <= 1 ? "disabled" : ""} class="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 disabled:opacity-40"><i class="fa-solid fa-chevron-left"></i></button><span class="min-w-14 text-center text-xs font-bold text-slate-700">${window.appState.schoolDeliveryHistoryPage} / ${pageCount}</span><button type="button" onclick="changeSchoolDeliveryHistoryPage(1)" ${window.appState.schoolDeliveryHistoryPage >= pageCount ? "disabled" : ""} class="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 disabled:opacity-40"><i class="fa-solid fa-chevron-right"></i></button></div>`;
  }
};

window.changeSchoolDeliveryHistoryPage = function (delta) {
  window.appState.schoolDeliveryHistoryPage = Math.max(1, (Number(window.appState.schoolDeliveryHistoryPage) || 1) + Number(delta || 0));
  window.renderSchoolDeliveryHistory();
};

window.openSchoolDeliveryEvidence = async function (fileId, fileName = "Foto berita acara") {
  let modal = document.getElementById("schoolDeliveryEvidenceModal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "schoolDeliveryEvidenceModal";
    modal.className = "fixed inset-0 z-[120] hidden items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm";
    modal.setAttribute("onclick", "if(event.target===this)closeSchoolDeliveryEvidence()");
    modal.innerHTML = `<section class="max-h-[90vh] w-full max-w-3xl overflow-hidden rounded-3xl border border-white/60 bg-white shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="schoolDeliveryEvidenceTitle"><header class="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5"><div class="min-w-0"><p class="text-[10px] font-bold uppercase tracking-wider text-sky-700">Foto bukti distribusi</p><h2 id="schoolDeliveryEvidenceTitle" class="mt-1 truncate text-sm font-bold text-slate-900">Berita acara</h2></div><button type="button" onclick="closeSchoolDeliveryEvidence()" class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200" aria-label="Tutup foto"><i class="fa-solid fa-xmark"></i></button></header><div class="max-h-[calc(90vh-120px)] overflow-y-auto bg-slate-50 p-3 sm:p-5"><p id="schoolDeliveryEvidenceStatus" class="rounded-xl border border-sky-100 bg-sky-50 p-4 text-center text-xs text-sky-800">Menyiapkan foto...</p><img id="schoolDeliveryEvidenceImage" alt="Foto bukti berita acara" class="mx-auto hidden max-h-[68vh] w-full rounded-xl bg-white object-contain shadow-sm" /><div class="mt-3 flex justify-end"><a id="schoolDeliveryEvidenceDriveLink" href="#" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"><i class="fa-brands fa-google-drive text-sky-700"></i>Buka di Google Drive</a></div></div></section>`;
    document.body.appendChild(modal);
  }
  const image = document.getElementById("schoolDeliveryEvidenceImage");
  const status = document.getElementById("schoolDeliveryEvidenceStatus");
  const openLink = document.getElementById("schoolDeliveryEvidenceDriveLink");
  if (!modal || !image || !fileId) return;
  if (window.appState.schoolDeliveryPreviewUrl) URL.revokeObjectURL(window.appState.schoolDeliveryPreviewUrl);
  window.appState.schoolDeliveryPreviewUrl = null;
  image.removeAttribute("src");
  document.getElementById("schoolDeliveryEvidenceTitle").textContent = fileName;
  openLink.href = `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view`;
  status.innerHTML = '<span class="mx-auto flex w-fit items-center gap-3"><span class="h-5 w-5 animate-spin rounded-full border-2 border-sky-200 border-t-sky-700"></span><span>Menghubungkan ke Google Drive dan memuat foto...</span></span>';
  status.classList.remove("hidden");
  image.classList.add("hidden");
  modal.classList.remove("hidden");
  modal.classList.add("flex");
  try {
    const accessToken = window.appState.driveAccessToken || await authorizeGoogleDrive();
    const response = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!response.ok) {
      if (response.status === 401) clearDriveToken();
      throw new Error("Foto bukti tidak dapat dibuka. Periksa akses folder Google Drive.");
    }
    const previewUrl = URL.createObjectURL(await response.blob());
    window.appState.schoolDeliveryPreviewUrl = previewUrl;
    image.src = previewUrl;
    image.classList.remove("hidden");
    status.classList.add("hidden");
  } catch (error) {
    status.textContent = error.message || "Foto bukti gagal dimuat.";
    showDriveApiError(error);
  }
};

window.closeSchoolDeliveryEvidence = function () {
  const modal = document.getElementById("schoolDeliveryEvidenceModal");
  const image = document.getElementById("schoolDeliveryEvidenceImage");
  modal?.classList.add("hidden");
  modal?.classList.remove("flex");
  image?.removeAttribute("src");
  if (window.appState.schoolDeliveryPreviewUrl) URL.revokeObjectURL(window.appState.schoolDeliveryPreviewUrl);
  window.appState.schoolDeliveryPreviewUrl = null;
};

window.editPM = function (id) {
  if (!canEditPM()) return showToast("Role Anda hanya dapat melihat data penerima manfaat", "error");
  const pm = window.appState.pms.find((item) => String(item.id) === String(id));
  if (!pm) return;
  document.getElementById("inputPMId").value = pm.id;
  document.getElementById("inputJenisPM").value = pm.jenis || "SD";
  document.getElementById("inputStatusPM").value = pm.status || "Aktif";
  const deactivationNoteField = document.getElementById(
    "inputCatatanNonaktifPM",
  );
  if (deactivationNoteField)
    deactivationNoteField.value = pm.catatanNonaktif || "";
  updatePMDeactivationNoteVisibility();
  document.getElementById("inputNamaPM").value = pm.nama || "";
  document.getElementById("inputLokasiPM").value = pm.lokasi || "";
  const picEmailInput = document.getElementById("inputPicEmailPM");
  const savedPicEmails = pm.jenis === "B3" ? [] : (pm.picEmails?.length ? pm.picEmails : pm.picEmail);
  if (picEmailInput?.type === "email") picEmailInput.value = normalizeAccountEmailList(savedPicEmails).join(", ");
  else window.renderPMPicEmailChips(savedPicEmails);
  document.getElementById("inputKaderEmailPM").value = pm.jenis === "B3" ? (pm.emailKader || pm.kaderEmail || pm.picEmail || "") : "";
  const savedDriver = getPMDriverProfiles().find((driver) =>
    String(driver.id) === String(pm.driverId || pm.driverEmail || "") ||
    (pm.platNomor && String(driver.platNomor || "").toUpperCase() === String(pm.platNomor).toUpperCase()) ||
    (pm.driver && String(driver.name || "").toLowerCase() === String(pm.driver).toLowerCase())
  );
  renderPMDriverOptions(savedDriver?.id || "");
  document.getElementById("inputDriverPM").value = savedDriver?.id || "";
  updateSelectedPMDriver();
  document.getElementById("inputLatitudePM").value = pm.latitude ?? "";
  document.getElementById("inputLongitudePM").value = pm.longitude ?? "";
  document.getElementById("modalPMTitle").innerText = "Edit Penerima Manfaat";
  renderPMTargetFields();
  const values =
    pm.jenis === "SD"
      ? {
          inputKelas13PM: pm.kelas13,
          inputKelas46PM: pm.kelas46,
          inputGuruTendikPM: pm.guruTendik,
        }
      : pm.jenis === "B3"
        ? {
            inputBalitaPM: pm.balita,
            inputBumilPM: pm.bumil,
            inputBusuiPM: pm.busui,
          }
        : { inputTargetPM: pm.target, inputGuruTendikPM: pm.guruTendik };
  Object.entries(values).forEach(([fieldId, value]) => {
    const field = document.getElementById(fieldId);
    if (field) field.value = value ?? 0;
  });
  updatePMTotalInput();
  document.getElementById("modalPM").classList.remove("hidden");
};

window.renderPMTargetFields = function () {
  const typeInput = document.getElementById("inputJenisPM");
  const container = document.getElementById("pmTargetFields");
  if (!typeInput || !container) return;
  updatePMEmailFieldVisibility();

  const fields =
    typeInput.value === "SD"
      ? [
          ["inputKelas13PM", "Jumlah Siswa Kelas 1-3", "210"],
          ["inputKelas46PM", "Jumlah Siswa Kelas 4-6", "200"],
          ["inputGuruTendikPM", "Jumlah Guru/Tendik", "0"],
        ]
      : typeInput.value === "B3"
        ? [
            ["inputBalitaPM", "Jumlah Balita", "0"],
            ["inputBumilPM", "Jumlah Bumil", "0"],
            ["inputBusuiPM", "Jumlah Busui", "0"],
          ]
        : [
            ["inputTargetPM", "Target Penerima", "450"],
            ...(["TK", "SMP", "SMA"].includes(typeInput.value)
              ? [["inputGuruTendikPM", "Jumlah Guru/Tendik", "0"]]
              : []),
          ];

  container.innerHTML = fields
    .map(
      ([id, label, placeholder]) => `
        <div>
          <label class="block font-semibold text-slate-700 mb-1">${label}</label>
          <input id="${id}" required min="0" type="number" placeholder="${placeholder}" class="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl outline-none" />
        </div>
      `,
    )
    .join("");
  container.oninput = updatePMTotalInput;
  updatePMTotalInput();
};

function updatePMTotalInput() {
  const totalField = document.getElementById("inputTotalPenerimaPM");
  const fields = document.getElementById("pmTargetFields");
  if (!totalField || !fields) return;
  const total = [...fields.querySelectorAll('input[type="number"]')].reduce(
    (sum, input) => sum + (Number(input.value) || 0),
    0,
  );
  totalField.value = String(total);
}

window.closeModalPM = function () {
  document.getElementById("modalPM")?.classList.add("hidden");
};

window.useCurrentLocationPM = function () {
  if (!navigator.geolocation) {
    showToast("Browser tidak mendukung lokasi perangkat", "error");
    return;
  }

  navigator.geolocation.getCurrentPosition(
    (position) => {
      document.getElementById("inputLatitudePM").value =
        position.coords.latitude.toFixed(6);
      document.getElementById("inputLongitudePM").value =
        position.coords.longitude.toFixed(6);
      showToast("Lokasi berhasil diambil", "success");
    },
    () =>
      showToast(
        "Lokasi tidak dapat diambil. Isi koordinat secara manual.",
        "error",
      ),
    { enableHighAccuracy: true, timeout: 10000 },
  );
};

window.savePM = async function (event) {
  if (!canEditPM()) return showToast("Role Anda hanya dapat melihat data penerima manfaat", "error");
  event.preventDefault();
  const id = document.getElementById("inputPMId").value || "pm_" + Date.now();
  const jenis = document.getElementById("inputJenisPM").value;
  const breakdown =
    jenis === "SD"
      ? {
          kelas13: Number(document.getElementById("inputKelas13PM").value),
          kelas46: Number(document.getElementById("inputKelas46PM").value),
          guruTendik: Number(
            document.getElementById("inputGuruTendikPM").value,
          ),
        }
      : jenis === "B3"
        ? {
            balita: Number(document.getElementById("inputBalitaPM").value),
            bumil: Number(document.getElementById("inputBumilPM").value),
            busui: Number(document.getElementById("inputBusuiPM").value),
          }
        : {
            target: Number(document.getElementById("inputTargetPM").value),
            ...(["TK", "SMP", "SMA"].includes(jenis)
              ? {
                  guruTendik: Number(
                    document.getElementById("inputGuruTendikPM").value,
                  ),
                }
              : {}),
          };
  const existingPM =
    window.appState.pms.find((item) => String(item.id) === String(id)) || {};
  const pmStatus = document.getElementById("inputStatusPM").value;
  const deactivationNote =
    document.getElementById("inputCatatanNonaktifPM")?.value.trim() || "";
  const latitudeInput = document.getElementById("inputLatitudePM").value.trim();
  const longitudeInput = document.getElementById("inputLongitudePM").value.trim();
  if (Object.values(breakdown).some((value) => !Number.isFinite(value) || value < 0)) {
    showToast("Jumlah penerima harus berupa angka nol atau lebih.", "error");
    return;
  }
  if (Boolean(latitudeInput) !== Boolean(longitudeInput)) {
    showToast("Isi latitude dan longitude bersama-sama, atau kosongkan keduanya.", "error");
    return;
  }
  if (latitudeInput && (!Number.isFinite(Number(latitudeInput)) || Number(latitudeInput) < -90 || Number(latitudeInput) > 90)) {
    showToast("Latitude harus berupa angka antara -90 dan 90.", "error");
    return;
  }
  if (longitudeInput && (!Number.isFinite(Number(longitudeInput)) || Number(longitudeInput) < -180 || Number(longitudeInput) > 180)) {
    showToast("Longitude harus berupa angka antara -180 dan 180.", "error");
    return;
  }
  if (pmStatus === "Nonaktif" && !deactivationNote) {
    showToast("Isi catatan alasan penonaktifan PM", "error");
    return;
  }
  if (pmStatus === "Aktif" && existingPM.status === "Nonaktif") {
    const confirmed = await showConfirmModal(
      "Aktifkan kembali PM ini? Jumlah porsi dan pagu akan dihitung kembali.",
      "Ya, aktifkan PM",
    );
    if (!confirmed) return;
  }
  const selectedDriver = getPMDriverProfiles().find((driver) => String(driver.id) === document.getElementById("inputDriverPM")?.value) || null;
  const rawPicValue = document.getElementById("inputPicEmailPM")?.value || "";
  const rawKaderEmail = normalizeAccountEmail(document.getElementById("inputKaderEmailPM")?.value || "");
  const rawPicEmails = jenis === "B3"
    ? []
    : String(rawPicValue).split(/[;,\n\r]+/).map(normalizeAccountEmail).filter(Boolean);
  const invalidPicEmails = rawPicEmails.filter((email) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
  if (invalidPicEmails.length) {
    showToast(`Format email PIC tidak valid: ${invalidPicEmails.join(", ")}`, "error");
    return;
  }
  if (jenis === "B3" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawKaderEmail)) {
    showToast("Masukkan email kader B3 dengan format yang benar.", "error");
    return;
  }
  if (new Set(rawPicEmails).size !== rawPicEmails.length) {
    showToast("Ada email PIC yang ditulis lebih dari sekali.", "error");
    return;
  }
  const picAssignedToOtherSchool = rawPicEmails.filter((email) => window.appState.pms.some((pm) =>
    String(pm.id) !== String(id) && pm.jenis !== "B3" && normalizeAccountEmailList(pm.picEmails?.length ? pm.picEmails : pm.picEmail).includes(email)
  ));
  if (picAssignedToOtherSchool.length) {
    showToast(`Email berikut sudah ditautkan ke sekolah lain: ${picAssignedToOtherSchool.join(", ")}`, "error");
    return;
  }
  const data = {
    id,
    jenis,
    nama: document.getElementById("inputNamaPM").value.trim(),
    target:
      jenis === "SD"
        ? breakdown.kelas13 + breakdown.kelas46
        : jenis === "B3"
          ? breakdown.balita + breakdown.bumil + breakdown.busui
          : breakdown.target,
    ...breakdown,
    totalPenerima: Object.values(breakdown).reduce(
      (sum, value) => sum + (Number(value) || 0),
      0,
    ),
    lokasi: document.getElementById("inputLokasiPM").value.trim(),
    picEmails: rawPicEmails,
    picEmail: rawPicEmails[0] || "",
    emailKader: jenis === "B3" ? rawKaderEmail : "",
    kaderEmail: jenis === "B3" ? rawKaderEmail : "",
    driverId: document.getElementById("inputDriverPM")?.value || "",
    driverEmail: selectedDriver?.email || "",
    driver: selectedDriver?.name || "",
    driverPhone: selectedDriver?.phone || "",
    platNomor: selectedDriver?.platNomor || "",
    latitude: latitudeInput ? Number(latitudeInput) : "",
    longitude: longitudeInput ? Number(longitudeInput) : "",
    status: pmStatus,
    catatanNonaktif: pmStatus === "Nonaktif" ? deactivationNote : "",
    dinonaktifkanPada:
      pmStatus === "Nonaktif"
        ? existingPM.dinonaktifkanPada || new Date().toISOString()
        : "",
  };

  const submitButton = event.submitter;
  setButtonLoading(submitButton, true, "Menyimpan...");
  try {
    await setDoc(doc(db, "pms", id), data);
    for (const picEmail of data.picEmails) {
      try {
        const picAccountRef = doc(db, "app_users", picEmail);
        const picAccount = await getDoc(picAccountRef);
        if (!picAccount.exists()) {
          const now = new Date().toISOString();
          await setDoc(picAccountRef, {
            email: picEmail,
            role: USER_ROLES.SCHOOL_PIC,
            active: true,
            createdAt: now,
            updatedAt: now,
            createdBy: normalizeAccountEmail(window.appState.user?.email),
          });
        }
      } catch (picAccountError) {
        console.warn(`PM tersimpan, tetapi akun PIC ${picEmail} belum dapat didaftarkan:`, picAccountError);
      }
    }
    upsertPMInState(data);
    renderDriverDistributionDashboard();
    const recapDate =
      document.getElementById("pmHistoryDate")?.value || getLocalDateString();
    let historySaved = false;
    try {
      await persistDailyPMSnapshot(recapDate);
      historySaved = true;
    } catch (historyError) {
      console.warn("PM saved, but daily recap failed:", historyError);
    }
    renderPMCards();
    updateDashboardMetrics();
    showToast(
      historySaved
        ? "Data PM dan rekap hariannya berhasil disimpan"
        : "Data PM tersimpan, tetapi rekap harian gagal. Periksa aturan pm_daily_history.",
      historySaved ? "success" : "error",
    );
    closeModalPM();
  } catch (err) {
    if (!canEditPM()) {
      showToast(err.message || "Data PM gagal disimpan", "error");
      return;
    }
    upsertPMInState(data);
    renderPMCards();
    updateDashboardMetrics();
    showToast("Data PM disimpan secara lokal", "info");
    closeModalPM();
  } finally {
    setButtonLoading(submitButton, false);
  }
};

function upsertPMInState(pm) {
  const uniquePMs = new Map();
  [...window.appState.pms, pm].forEach((item) =>
    uniquePMs.set(String(item.id), item),
  );
  window.appState.pms = [...uniquePMs.values()];
  updateActivePmBastCount();
}

function renderDokumenTable() {
  const tbody = document.getElementById("dokumenTableBody");
  if (!tbody) return;
  renderDriveQuota();

  const files = window.appState.dokumen;
  const pageCount = Math.max(
    1,
    Math.ceil(files.length / window.appState.drivePageSize),
  );
  window.appState.drivePage = Math.min(window.appState.drivePage, pageCount);
  const pageStart =
    (window.appState.drivePage - 1) * window.appState.drivePageSize;
  const pageFiles = files.slice(
    pageStart,
    pageStart + window.appState.drivePageSize,
  );
  const pageLabel = document.getElementById("drivePageLabel");
  const countLabel = document.getElementById("driveFilesCount");
  const previousButton = document.getElementById("drivePreviousPage");
  const nextButton = document.getElementById("driveNextPage");
  const pageSizeSelect = document.getElementById("drivePageSize");
  if (pageLabel)
    pageLabel.textContent = `Halaman ${window.appState.drivePage} / ${pageCount}`;
  if (countLabel)
    countLabel.textContent = `${files.length.toLocaleString("id-ID")} item`;
  if (previousButton) previousButton.disabled = window.appState.drivePage <= 1;
  if (nextButton) nextButton.disabled = window.appState.drivePage >= pageCount;
  if (pageSizeSelect)
    pageSizeSelect.value = String(window.appState.drivePageSize);

  document
    .getElementById("driveLayoutGridBtn")
    ?.classList.toggle(
      "drive-view-active",
      window.appState.driveLayout === "grid",
    );
  document
    .getElementById("driveLayoutListBtn")
    ?.classList.toggle(
      "drive-view-active",
      window.appState.driveLayout === "list",
    );

  if (!window.appState.dokumen.length) {
    if (
      !window.appState.driveLoaded &&
      window.appState.user &&
      window.appState.driveAccessToken
    ) {
      tbody.innerHTML = `<tr><td colspan="7" class="py-10 text-center text-sm font-medium text-sky-700"><i class="fa-solid fa-spinner fa-spin mr-2"></i>Memuat file dari Google Drive...</td></tr>`;
      return;
    }
    const emptyMessage = !window.appState.user
      ? "Login Google untuk melihat file Drive."
      : !window.appState.driveAccessToken
        ? "Login web tetap aktif. Klik Sambungkan Drive untuk memperbarui sesi Google Drive."
        : "Folder ini belum berisi file atau subfolder.";
    tbody.innerHTML = `<tr><td colspan="7" class="text-center py-8 text-slate-400">${emptyMessage}</td></tr>`;
    return;
  }

  if (window.appState.driveLayout === "grid") {
    tbody.innerHTML = `<tr><td colspan="7" class="p-4"><div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">${pageFiles
      .map((file) => {
        const fileId = escapeHtml(file.id);
        const title = escapeHtml(file.name || "-");
        const category = escapeHtml(getDriveCategory(file));
        const isFolder = file.mimeType === "application/vnd.google-apps.folder";
        const compactType = isFolder ? "FOLDER" : getShortFileType(file);
        const icon = isFolder ? "fa-folder" : isDriveImage(file) ? "fa-image" : "fa-file-lines";
        const clickAction = isFolder ? `openDriveFolder('${fileId}',decodeURIComponent('${encodeURIComponent(file.name || "Folder")}'))` : `showDriveFileDetails('${fileId}')`;
        const actions = isFolder
          ? `<button onclick="${clickAction}" title="Buka folder"><i class="fa-solid fa-folder-open"></i></button>`
          : `<button onclick="downloadDriveFile('${fileId}', this)" title="Download"><i class="fa-solid fa-download"></i></button><button onclick="handleDriveFileAction('edit','${fileId}')" title="Edit"><i class="fa-solid fa-pen-to-square"></i></button><button onclick="handleDriveFileAction('delete','${fileId}')" title="Pindahkan ke Sampah"><i class="fa-solid fa-trash-can"></i></button>`;
        return `<article class="drive-file-card"><div class="flex items-start justify-between gap-3"><button onclick="${clickAction}" class="drive-file-icon ${isFolder ? "text-amber-600 bg-amber-50" : ""}"><i class="fa-solid ${icon}"></i></button><span class="drive-file-type">${escapeHtml(compactType)}</span></div><button onclick="${clickAction}" class="drive-grid-title">${title}</button><span class="drive-file-category">${isFolder ? "Buka untuk melihat isi folder" : category}</span><div class="drive-grid-meta"><span>${isFolder ? "Folder Google Drive" : formatFileSize(file.size)}</span><span>${formatDriveDate(file.modifiedTime)}</span></div><div class="drive-grid-actions">${actions}</div></article>`;
      })
      .join("")}</div></td></tr>`;
    return;
  }

  tbody.innerHTML = pageFiles
    .map((documentItem) => {
      const fileId = escapeHtml(documentItem.id);
      const title = escapeHtml(documentItem.name || "-");
      const category = escapeHtml(getDriveCategory(documentItem));
      const isFolder = documentItem.mimeType === "application/vnd.google-apps.folder";
      const mimeType = isFolder ? "FOLDER" : escapeHtml(getShortFileType(documentItem));
      const icon = isFolder ? "fa-folder text-amber-500" : isDriveImage(documentItem) ? "fa-image text-sky-600" : "fa-file-lines text-sky-600";
      const openAction = isFolder
        ? `openDriveFolder('${fileId}',decodeURIComponent('${encodeURIComponent(documentItem.name || "Folder")}'))`
        : `showDriveFileDetails('${fileId}')`;
      const actions = isFolder
        ? `<button type="button" onclick="${openAction}" class="rounded-lg bg-amber-50 px-3 py-2 font-bold text-amber-700 hover:bg-amber-100" title="Buka folder"><i class="fa-solid fa-folder-open mr-1"></i>Buka folder</button>`
        : `<button onclick="downloadDriveFile('${fileId}', this)" class="p-2 text-emerald-600 hover:bg-emerald-50 rounded-lg" title="Download"><i class="fa-solid fa-download"></i></button><button onclick="handleDriveFileAction('edit','${fileId}')" class="p-2 text-sky-600 hover:bg-sky-50 rounded-lg" title="Edit metadata"><i class="fa-solid fa-pen-to-square"></i></button><button onclick="handleDriveFileAction('delete','${fileId}')" class="p-2 text-red-600 hover:bg-red-50 rounded-lg" title="Pindahkan ke Sampah"><i class="fa-solid fa-trash-can"></i></button>`;
      return `
        <tr class="hover:bg-slate-50/80 transition-colors">
          <td class="py-3.5 px-5"><button onclick="${openAction}" class="text-left font-bold text-slate-800 hover:text-sky-700"><i class="fa-solid ${icon} mr-2"></i>${title}</button></td>
          <td class="py-3.5 px-5">${isFolder ? '<span class="rounded-full bg-amber-50 px-2.5 py-1 text-[10px] font-bold text-amber-700">Folder</span>' : `<span class="drive-table-category">${category}</span>`}</td>
          <td class="py-3.5 px-5 whitespace-nowrap">${formatDriveDate(documentItem.createdTime)}</td>
          <td class="py-3.5 px-5 whitespace-nowrap">${formatDriveDate(documentItem.modifiedTime)}</td>
          <td class="py-3.5 px-5 text-right whitespace-nowrap">${isFolder ? "—" : formatFileSize(documentItem.size)}</td>
          <td class="py-3.5 px-5 max-w-24 truncate" title="${escapeHtml(documentItem.mimeType || "-")}"><span class="drive-file-type">${escapeHtml(mimeType)}</span></td>
          <td class="py-3.5 px-5 text-right whitespace-nowrap">${actions}</td>
        </tr>
      `;
    })
    .join("");
}

window.setDriveLayout = function (layout) {
  window.appState.driveLayout = layout === "grid" ? "grid" : "list";
  renderDokumenTable();
};

window.changeDrivePage = function (direction) {
  const maxPage = Math.max(
    1,
    Math.ceil(window.appState.dokumen.length / window.appState.drivePageSize),
  );
  window.appState.drivePage = Math.min(
    maxPage,
    Math.max(1, window.appState.drivePage + direction),
  );
  renderDokumenTable();
};

window.changeDrivePageSize = function (value) {
  window.appState.drivePageSize = Number(value) || 10;
  window.appState.drivePage = 1;
  renderDokumenTable();
};

function escapeHtml(value) {
  return String(value).replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character],
  );
}

function renderMasterBarangTable() {
  const tbody = document.getElementById("masterBarangTableBody");
  if (!tbody) return;
  const canManage = canEditOperationalData();
  const pagination = document.getElementById("masterBarangPagination");
  if (!window.appState.masterBarangLoaded) {
    tbody.innerHTML = `<tr><td colspan="8" class="px-5 py-10 text-center text-sky-700"><i class="fa-solid fa-spinner fa-spin mr-2"></i>Memuat master barang...</td></tr>`;
    if (pagination) pagination.innerHTML = "";
    return;
  }
  if (window.appState.masterBarangError) {
    tbody.innerHTML = `<tr><td colspan="8" class="px-5 py-8 text-center text-amber-800">${escapeHtml(window.appState.masterBarangError)}</td></tr>`;
    if (pagination) pagination.innerHTML = "";
    return;
  }
  const query = (document.getElementById("masterBarangSearch")?.value || "")
    .trim()
    .toLocaleLowerCase("id-ID");
  const supplierNameFor = (item) =>
    (window.appState.suppliers || []).find(
      (supplier) => String(supplier.id) === String(item.supplierId || ""),
    )?.nama ||
    item.supplierName ||
    "";
  const category =
    document.getElementById("masterBarangFilterCategory")?.value || "ALL";
  const filterKey = `${category}|${query}`;
  if (window.appState.masterBarangFilterKey !== filterKey) {
    window.appState.masterBarangFilterKey = filterKey;
    window.appState.masterBarangPage = 1;
  }
  const items = (window.appState.masterBarang || [])
    .filter((item) => category === "ALL" || item.kategori === category)
    .filter((item) =>
      `${item.nama || ""} ${item.merek || item.merk || item.brand || ""} ${item.satuan || ""} ${supplierNameFor(item)}`
        .toLocaleLowerCase("id-ID")
        .includes(query),
    )
    .sort((a, b) =>
      String(a.nama || "").localeCompare(String(b.nama || ""), "id"),
    );
  if (!items.length) {
    tbody.innerHTML = `<tr><td colspan="8" class="px-5 py-8 text-center text-slate-400">${query ? "Master barang tidak ditemukan." : "Belum ada master barang. Tambahkan barang untuk digunakan pada form barang."}</td></tr>`;
    if (pagination) pagination.innerHTML = "";
    return;
  }
  const pageSize = Number(window.appState.masterBarangPageSize) || 10;
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  window.appState.masterBarangPage = Math.min(
    pageCount,
    Math.max(1, Number(window.appState.masterBarangPage) || 1),
  );
  const pageStart = (window.appState.masterBarangPage - 1) * pageSize;
  const visibleItems = items.slice(pageStart, pageStart + pageSize);
  tbody.innerHTML = visibleItems
    .map((item) => {
      const id = encodeURIComponent(String(item.id));
      const categoryLabel =
        item.kategori === "operasional" ? "Operasional" : "Bahan Baku";
      const updatedAt = item.updatedAt
        ? new Date(item.updatedAt).toLocaleDateString("id-ID")
        : "-";
      const actions = canManage ? `<details class="master-barang-actions relative inline-block" onclick="event.stopPropagation()" onkeydown="event.stopPropagation()"><summary class="flex h-10 w-10 cursor-pointer list-none items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100" aria-label="Aksi ${escapeHtml(item.nama || "barang")}" title="Aksi"><i class="fa-solid fa-ellipsis-vertical"></i></summary><div class="absolute right-0 top-11 z-50 min-w-40 overflow-hidden rounded-xl border border-slate-200 bg-white p-1.5 text-left shadow-xl"><button type="button" onclick="event.stopPropagation();this.closest('details').open=false;editMasterBarang(decodeURIComponent('${id}'))" class="flex min-h-10 w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-sky-50 hover:text-sky-700"><i class="fa-solid fa-pen-to-square w-4"></i>Edit</button><button type="button" onclick="event.stopPropagation();this.closest('details').open=false;deleteMasterBarang(decodeURIComponent('${id}'))" class="flex min-h-10 w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50"><i class="fa-solid fa-trash-can w-4"></i>Hapus</button></div></details>` : "";
      const brand = item.merek || item.merk || item.brand || "-";
      return `<tr class="master-barang-row cursor-pointer hover:bg-slate-50" role="button" tabindex="0" onclick="openMasterBarangDetail(decodeURIComponent('${id}'))" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();openMasterBarangDetail(decodeURIComponent('${id}'))}"><td class="px-5 py-4 font-bold text-slate-800">${escapeHtml(item.nama || "-")}</td><td class="px-5 py-4"><span class="rounded-full ${item.kategori === "operasional" ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"} px-2.5 py-1 text-[10px] font-bold">${categoryLabel}</span></td><td class="px-5 py-4">${escapeHtml(brand)}</td><td class="px-5 py-4">${escapeHtml(item.satuan || "-")}</td><td class="px-5 py-4 font-semibold">${item.harga === null || item.harga === undefined || item.harga === "" ? "-" : formatRupiah(item.harga)}</td><td class="px-5 py-4">${escapeHtml(supplierNameFor(item) || "-")}</td><td class="px-5 py-4">${escapeHtml(updatedAt)}</td><td class="px-5 py-4 text-right">${actions}</td></tr>`;
    })
    .join("");
  if (pagination) {
    const firstItem = pageStart + 1;
    const lastItem = Math.min(pageStart + pageSize, items.length);
    pagination.innerHTML = `<div class="text-xs text-slate-500">Menampilkan ${firstItem}-${lastItem} dari ${items.length} master</div><div class="flex items-center gap-2"><label class="flex items-center gap-2 text-xs text-slate-500">Baris<select onchange="changeMasterBarangPageSize(this.value)" class="rounded-lg border border-slate-200 bg-white px-2 py-1.5"><option value="10" ${pageSize === 10 ? "selected" : ""}>10</option><option value="25" ${pageSize === 25 ? "selected" : ""}>25</option><option value="50" ${pageSize === 50 ? "selected" : ""}>50</option></select></label><button type="button" onclick="changeMasterBarangPage(-1)" ${window.appState.masterBarangPage <= 1 ? "disabled" : ""} aria-label="Halaman sebelumnya" class="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"><i class="fa-solid fa-chevron-left"></i></button><span class="min-w-20 text-center text-xs font-semibold text-slate-600">${window.appState.masterBarangPage} / ${pageCount}</span><button type="button" onclick="changeMasterBarangPage(1)" ${window.appState.masterBarangPage >= pageCount ? "disabled" : ""} aria-label="Halaman berikutnya" class="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"><i class="fa-solid fa-chevron-right"></i></button></div>`;
  }
}

window.renderMasterBarangTable = renderMasterBarangTable;

window.refreshMasterBarangSupplierOptions = function (
  selectedId,
  selectedName,
) {
  const select = document.getElementById("masterBarangSupplier");
  if (!select) return;
  let currentId =
    selectedId === undefined
      ? select.dataset.pendingSupplierId || select.value
      : String(selectedId || "");
  const currentName =
    selectedName === undefined
      ? select.dataset.pendingSupplierName || ""
      : String(selectedName || "");
  select.dataset.pendingSupplierId = currentId;
  select.dataset.pendingSupplierName = currentName;
  const suppliers = window.appState.suppliers || [];
  const placeholder = !window.appState.suppliersLoaded
    ? "Memuat supplier..."
    : suppliers.length
      ? "Pilih supplier default"
      : "Belum ada data supplier";
  select.innerHTML = `<option value="">${escapeHtml(placeholder)}</option>${suppliers
    .map(
      (supplier) =>
        `<option value="${escapeHtml(String(supplier.id))}">${escapeHtml(supplier.nama || "Supplier")}</option>`,
    )
    .join("")}`;
  if (
    !suppliers.some((supplier) => String(supplier.id) === currentId) &&
    currentName
  ) {
    const normalizedName = currentName.trim().toLocaleLowerCase("id-ID");
    currentId =
      suppliers.find(
        (supplier) =>
          String(supplier.nama || "")
            .trim()
            .toLocaleLowerCase("id-ID") === normalizedName,
      )?.id || currentId;
    select.dataset.pendingSupplierId = String(currentId);
  }
  if (suppliers.some((supplier) => String(supplier.id) === currentId))
    select.value = currentId;
};

window.changeMasterBarangPage = function (direction) {
  window.appState.masterBarangPage = Math.max(
    1,
    (Number(window.appState.masterBarangPage) || 1) + Number(direction),
  );
  renderMasterBarangTable();
};

window.changeMasterBarangPageSize = function (value) {
  window.appState.masterBarangPageSize = Number(value) || 10;
  window.appState.masterBarangPage = 1;
  renderMasterBarangTable();
};

window.openMasterBarangModal = function (id = "") {
  if (!canEditOperationalData()) return showToast("Role Anda tidak dapat mengubah Master Barang", "error");
  const form = document.getElementById("masterBarangForm");
  if (!form) return;
  form.reset();
  document.getElementById("masterBarangId").value = id;
  const item = window.appState.masterBarang.find(
    (entry) => String(entry.id) === String(id),
  );
  document.getElementById("masterBarangCategory").value =
    item?.kategori || "bahan_baku";
  document.getElementById("masterBarangName").value = item?.nama || "";
  document.getElementById("masterBarangBrand").value =
    item?.merek || item?.merk || item?.brand || "";
  document.getElementById("masterBarangUnit").value = item?.satuan || "";
  document.getElementById("masterBarangPrice").value =
    item?.harga === null || item?.harga === undefined
      ? ""
      : formatRupiah(item.harga);
  window.refreshMasterBarangSupplierOptions(
    item?.supplierId || "",
    item?.supplierName || "",
  );
  document.getElementById("masterBarangModalTitle").textContent = id
    ? "Edit Master Barang"
    : "Tambah Master Barang";
  document.getElementById("masterBarangModal").classList.remove("hidden");
  document.getElementById("masterBarangModal").classList.add("flex");
};

window.openMasterBarangDetail = function (id) {
  const item = (window.appState.masterBarang || []).find((entry) => String(entry.id) === String(id));
  const modal = document.getElementById("masterBarangDetailModal");
  const fields = document.getElementById("masterBarangDetailFields");
  if (!item || !modal || !fields) return;
  const supplier = (window.appState.suppliers || []).find((entry) => String(entry.id) === String(item.supplierId || ""))?.nama || item.supplierName || "Belum dipilih";
  const category = item.kategori === "operasional" ? "Operasional" : "Bahan Baku";
  const price = item.harga === null || item.harga === undefined || item.harga === "" ? "Belum diatur" : formatRupiah(item.harga);
  const updatedAt = item.updatedAt ? new Date(item.updatedAt).toLocaleDateString("id-ID") : "Belum tersedia";
  document.getElementById("masterBarangDetailTitle").textContent = item.nama || "Detail barang";
  fields.innerHTML = [
    ["Kategori", category],
    ["Merek", item.merek || item.merk || item.brand || "Tidak ada"],
    ["Satuan", item.satuan || "Belum diatur"],
    ["Harga satuan", price],
    ["Supplier default", supplier],
    ["Diperbarui", updatedAt],
  ].map(([label, value]) => `<div class="rounded-xl bg-slate-50 px-3 py-3"><p class="text-[10px] font-semibold uppercase tracking-wide text-slate-400">${escapeHtml(label)}</p><p class="mt-1 break-words text-sm font-semibold text-slate-800">${escapeHtml(value)}</p></div>`).join("");
  const editButton = document.getElementById("masterBarangDetailEditButton");
  editButton?.classList.toggle("hidden", !canEditOperationalData());
  if (editButton) editButton.onclick = () => { window.closeMasterBarangDetail(); window.openMasterBarangModal(String(item.id)); };
  modal.classList.remove("hidden");
  modal.classList.add("flex");
};

window.closeMasterBarangDetail = function () {
  const modal = document.getElementById("masterBarangDetailModal");
  modal?.classList.add("hidden");
  modal?.classList.remove("flex");
};

window.editMasterBarang = function (id) {
  window.openMasterBarangModal(id);
};

window.closeMasterBarangModal = function () {
  document.getElementById("masterBarangModal")?.classList.add("hidden");
  document.getElementById("masterBarangModal")?.classList.remove("flex");
};

window.saveMasterBarang = async function (event) {
  if (!canEditOperationalData()) return showToast("Role Anda tidak dapat mengubah Master Barang", "error");
  event.preventDefault();
  const id =
    document.getElementById("masterBarangId").value || `master_${Date.now()}`;
  const category = document.getElementById("masterBarangCategory").value;
  const name = document.getElementById("masterBarangName").value.trim();
  const brand = document.getElementById("masterBarangBrand").value.trim();
  const unit = document.getElementById("masterBarangUnit").value.trim();
  const existing = window.appState.masterBarang.find(
    (item) => String(item.id) === id,
  );
  const rawPrice = document
    .getElementById("masterBarangPrice")
    .value.replace(/\D/g, "");
  let harga = null;
  if (rawPrice !== "") harga = Number(rawPrice);
  else if (
    existing?.harga !== undefined &&
    existing.harga !== null &&
    existing.harga !== ""
  )
    harga = Number(existing.harga);
  if (
    (category === "bahan_baku" &&
      (!Number.isFinite(harga) || harga < 0)) ||
    (harga !== null && (!Number.isFinite(harga) || harga < 0))
  )
    return showToast(
      "Harga satuan bahan baku wajib diisi dengan angka nol atau lebih.",
      "error",
    );
  const supplierSelect = document.getElementById("masterBarangSupplier");
  const supplierId =
    supplierSelect.dataset.pendingSupplierId || supplierSelect.value;
  const supplier = (window.appState.suppliers || []).find(
    (entry) => String(entry.id) === String(supplierId),
  );
  if (!window.appState.suppliersLoaded)
    return showToast("Data supplier masih dimuat. Coba simpan kembali sebentar lagi.", "error");
  if (!supplierId)
    return showToast("Supplier default wajib dipilih agar otomatis terisi pada SPP.", "error");
  if (supplierId && !supplier)
    return showToast(
      "Supplier yang dipilih sudah tidak tersedia. Muat ulang pilihan supplier.",
      "error",
    );
  const duplicate = window.appState.masterBarang.some(
    (item) =>
      String(item.id) !== id &&
      item.kategori === category &&
      String(item.nama || "")
        .trim()
        .toLocaleLowerCase("id-ID") === name.toLocaleLowerCase("id-ID"),
  );
  if (duplicate)
    return showToast("Nama barang sudah ada pada kategori tersebut", "error");
  const data = {
    kategori: category,
    nama: name,
    merek: brand,
    satuan: unit,
    harga,
    supplierId: supplier?.id || "",
    supplierName: supplier?.nama || "",
    createdAt: existing?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  const submitButton = event.submitter;
  setButtonLoading(submitButton, true, "Menyimpan...");
  try {
    await setDoc(doc(db, "master_items", id), data);
    window.closeMasterBarangModal();
    showToast("Master barang berhasil disimpan", "success");
  } catch (error) {
    showToast(error.message || "Master barang gagal disimpan", "error");
  } finally {
    setButtonLoading(submitButton, false);
  }
};

window.deleteMasterBarang = async function (id) {
  window.promptMasterBarangDelete(id);
};

window.refreshMasterBarangOptions = function (fallbackItem = null) {
  const select = document.getElementById("inputMasterBarang");
  if (!select) return;
  const category = isOperationalPage() ? "operasional" : "bahan_baku";
  const editingId = document.getElementById("barangId")?.value || "";
  const currentItem =
    fallbackItem ||
    (editingId
      ? getCurrentBarangItems().find(
          (item) => String(item.id) === String(editingId),
        )
      : null);
  const matchingItems = (window.appState.masterBarang || [])
    .filter((item) => item.kategori === category)
    .sort((a, b) =>
      String(a.nama || "").localeCompare(String(b.nama || ""), "id"),
    );
  const linkedMaster = currentItem
    ? matchingItems.find(
        (item) =>
          (currentItem.masterItemId &&
            String(item.id) === String(currentItem.masterItemId)) ||
          (String(item.nama || "")
            .trim()
            .toLocaleLowerCase("id-ID") ===
            String(currentItem.nama || currentItem.name || "")
              .trim()
              .toLocaleLowerCase("id-ID") &&
            String(item.satuan || "")
              .trim()
              .toLocaleLowerCase("id-ID") ===
              String(currentItem.satuan || "")
                .trim()
                .toLocaleLowerCase("id-ID")),
      )
    : null;
  const selectedValue = select.value;
  const hasFallback = currentItem && !linkedMaster;
  const placeholder = !window.appState.masterBarangLoaded
    ? "Memuat master barang..."
    : window.appState.masterBarangError
      ? "Master barang tidak dapat diakses"
      : matchingItems.length
        ? "Pilih barang dari master"
        : "Belum ada master pada kategori ini";
  select.innerHTML = `<option value="">${escapeHtml(placeholder)}</option>${matchingItems.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.nama)} - ${escapeHtml(item.satuan)}</option>`).join("")}`;
  if (hasFallback) {
    const fallbackValue = `legacy:${currentItem.id}`;
    select.add(
      new Option(
        `${currentItem.nama || currentItem.name || "Barang lama"} - ${currentItem.satuan || "unit"} (belum di master)`,
        fallbackValue,
      ),
    );
    select.value = fallbackValue;
    window.selectMasterBarangForEntry(fallbackValue, currentItem);
  } else if (linkedMaster) {
    select.value = String(linkedMaster.id);
    window.selectMasterBarangForEntry(select.value);
  } else if (matchingItems.some((item) => String(item.id) === selectedValue)) {
    select.value = selectedValue;
  } else {
    select.value = "";
    window.selectMasterBarangForEntry("");
  }
};

window.selectMasterBarangForEntry = function (masterId, fallbackItem = null) {
  const nameInput = document.getElementById("inputNamaBarang");
  const unitInput = document.getElementById("inputSatuanBarang");
  const item = window.appState.masterBarang.find(
    (entry) => String(entry.id) === String(masterId),
  );
  if (item) {
    if (nameInput) nameInput.value = item.nama || "";
    if (unitInput) unitInput.value = item.satuan || "";
  } else if (String(masterId || "").startsWith("legacy:") && fallbackItem) {
    if (nameInput)
      nameInput.value = fallbackItem.nama || fallbackItem.name || "";
    if (unitInput) unitInput.value = fallbackItem.satuan || "";
  } else {
    if (nameInput) nameInput.value = "";
    if (unitInput) unitInput.value = "";
  }
};

window.openModalBarang = function () {
  document.getElementById("formBarang").reset();
  document.getElementById("barangId").value = "";
  window.refreshMasterBarangOptions();
  document.getElementById("modalBarangTitle").innerText = isOperationalPage()
    ? "Tambah Barang Operasional"
    : "Tambah Barang Baru";
  document.getElementById("inputTanggalBarang").value = new Date()
    .toISOString()
    .split("T")[0];
  document.getElementById("modalBarang").classList.remove("hidden");
};

function formatRupiah(value) {
  const amount = Number(String(value ?? "").replace(/\D/g, ""));
  return amount ? `Rp ${amount.toLocaleString("id-ID")}` : "Rp 0";
}

window.formatMasterBarangPrice = function (input) {
  const digits = String(input.value || "").replace(/\D/g, "");
  input.value = digits ? formatRupiah(digits) : "";
};

function formatRupiahSigned(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return formatRupiah(value);
  return amount < 0
    ? `-Rp ${Math.abs(amount).toLocaleString("id-ID")}`
    : formatRupiah(amount);
}

window.formatHargaBarang = function (input) {
  input.value = formatRupiah(input.value);
};

window.closeModalBarang = function () {
  document.getElementById("modalBarang").classList.add("hidden");
};

window.openDetailBarang = function (id) {
  const item = getCurrentBarangItems().find((b) => String(b.id) === String(id));
  if (!item) return;
  window.appState.selectedBarangId = item.id;

  const latestArrival = getLatestArrival(item);
  const firebasePhoto =
    item.statusAdmin === "ACC"
      ? latestArrival?.photoDataUrl ||
        (latestArrival?.photoId
          ? window.appState.arrivalPhotoCache?.[latestArrival.photoId]
          : "") ||
        latestArrival?.photoUrl ||
        item.fotoPenerimaan ||
        item.foto ||
        item.fotoUrl ||
        item.imageUrl ||
        (latestArrival?.photoId ? "" : item.img) ||
        ""
      : "";
  document.getElementById("detailFoto").src = firebasePhoto;
  if (!firebasePhoto && latestArrival?.photoId && item.statusAdmin === "ACC") {
    document.getElementById("detailFoto").classList.remove("hidden");
    document.getElementById("detailFoto").src = "";
    getDoc(doc(db, "barang_arrival_photos", String(latestArrival.photoId)))
      .then((photoSnapshot) => {
        const photoData = photoSnapshot.exists() ? photoSnapshot.data() : null;
        const dataUrl =
          photoData?.dataUrl ||
          photoData?.base64 ||
          photoData?.foto ||
          photoData?.image ||
          "";
        if (!dataUrl) return;
        window.appState.arrivalPhotoCache ||= {};
        window.appState.arrivalPhotoCache[latestArrival.photoId] = dataUrl;
        if (String(window.appState.selectedBarangId) === String(item.id)) {
          const photoElement = document.getElementById("detailFoto");
          photoElement.src = dataUrl;
          photoElement.classList.remove("hidden");
        }
      })
      .catch((error) => console.warn("Could not load arrival photo:", error));
  }
  document.getElementById("detailFoto").onerror = () => {
    document.getElementById("detailFoto").classList.add("hidden");
  };
  document
    .getElementById("detailFoto")
    .classList.toggle("hidden", !firebasePhoto);
  document.getElementById("detailNama").innerText =
    item.nama || item.name || "-";
  document.getElementById("detailTipeBadge").innerText = item.tipe || "Utama";
  document.getElementById("detailHarga").innerText = formatRupiah(item.harga);
  document.getElementById("detailTanggal").innerText = item.tanggal || "-";
  document.getElementById("detailKebutuhan").innerText = item.kebutuhan || 0;
  document.getElementById("detailDatang").innerText =
    getItemReceivedQuantity(item);
  document.getElementById("detailSatuan").innerText = item.satuan || "-";
  document.getElementById("detailStatusAdmin").innerText =
    item.statusAdmin || "Pending";
  document.getElementById("detailStatusSuperAdmin").innerText =
    item.statusSuperAdmin || "Pending";
  document
    .getElementById("approveAdminBtn")
    .classList.toggle("hidden", item.statusAdmin === "ACC" || !canEditOperationalData());
  document
    .getElementById("approveSuperAdminBtn")
    .classList.toggle("hidden", item.statusSuperAdmin === "ACC" || !canApproveFinalBarang());

  document.getElementById("modalDetailBarang").classList.remove("hidden");
};

window.closeDetailBarang = function () {
  document.getElementById("modalDetailBarang").classList.add("hidden");
};

window.editBarang = function (id) {
  if (!canEditOperationalData()) return showToast("Role Anda tidak dapat mengubah data barang", "error");
  const item = getCurrentBarangItems().find((b) => String(b.id) === String(id));
  if (!item) return;

  document.getElementById("barangId").value = item.id;
  window.refreshMasterBarangOptions(item);
  document.getElementById("inputNamaBarang").value =
    item.nama || item.name || "";
  document.getElementById("inputTanggalBarang").value = item.tanggal || "";
  document.getElementById("inputTipeBarang").value = item.tipe || "Utama";
  document.getElementById("inputHargaBarang").value = item.harga
    ? formatRupiah(item.harga)
    : "";
  document.getElementById("inputSatuanBarang").value = item.satuan || "";
  document.getElementById("inputKebutuhanBarang").value = item.kebutuhan || "";

  document.getElementById("modalBarangTitle").innerText = isOperationalPage()
    ? "Edit Barang Operasional"
    : "Edit Data Barang";
  document.getElementById("modalBarang").classList.remove("hidden");
};

window.saveBarang = async function (e) {
  if (!canEditOperationalData()) return showToast("Role Anda tidak dapat mengubah data barang", "error");
  e.preventDefault();
  const id = document.getElementById("barangId").value || "b_" + Date.now();
  const currentItems = getCurrentBarangItems();
  const existing = currentItems.find((b) => String(b.id) === String(id)) || {};
  const masterSelection = document.getElementById("inputMasterBarang").value;
  const selectedMaster = window.appState.masterBarang.find(
    (item) => String(item.id) === String(masterSelection),
  );
  const expectedCategory = isOperationalPage() ? "operasional" : "bahan_baku";
  const isLegacySelection = masterSelection.startsWith("legacy:");
  if (
    (!existing.id && !selectedMaster) ||
    (selectedMaster && selectedMaster.kategori !== expectedCategory)
  )
    return showToast(
      "Pilih master barang sesuai kategori halaman ini",
      "error",
    );
  if (isLegacySelection && !existing.id)
    return showToast(
      "Pilih barang dari Master Barang sebelum menyimpan",
      "error",
    );

  const data = {
    id,
    nama:
      selectedMaster?.nama || document.getElementById("inputNamaBarang").value,
    merek:
      selectedMaster?.merek || selectedMaster?.merk || selectedMaster?.brand || existing.merek || "",
    masterItemId: selectedMaster?.id || existing.masterItemId || "",
    kategoriBarang: expectedCategory,
    tanggal: document.getElementById("inputTanggalBarang").value,
    tipe: document.getElementById("inputTipeBarang").value,
    harga: Number(
      document.getElementById("inputHargaBarang").value.replace(/\D/g, ""),
    ),
    kebutuhan: Number(
      document.getElementById("inputKebutuhanBarang")?.value ||
        existing.kebutuhan ||
        0,
    ),
    satuan:
      selectedMaster?.satuan ||
      document.getElementById("inputSatuanBarang").value.trim(),
    datang: existing.datang || 0,
    stockHistory: Array.isArray(existing.stockHistory)
      ? existing.stockHistory
      : [],
    arrivalHistory: Array.isArray(existing.arrivalHistory)
      ? existing.arrivalHistory
      : [],
    statusAdmin: existing.statusAdmin || "Pending",
    statusSuperAdmin: existing.statusSuperAdmin || "Pending",
    img: existing.img || "",
  };

  try {
    await setDoc(doc(db, getCurrentBarangCollection(), id), data);
    showToast(
      isOperationalPage()
        ? "Data barang operasional berhasil disimpan!"
        : "Data barang berhasil disimpan!",
      "success",
    );
  } catch (err) {
    const idx = currentItems.findIndex((b) => String(b.id) === String(id));
    if (idx >= 0) currentItems[idx] = data;
    else currentItems.unshift(data);
    renderBarangTable();
    if (!isOperationalPage()) renderStockTable();
    showToast(
      isOperationalPage()
        ? "Barang operasional disimpan secara lokal"
        : "Disimpan secara lokal",
      "info",
    );
  }
  closeModalBarang();
};

window.approveBarang = async function (id, statusField) {
  const allowed = statusField === "statusSuperAdmin" ? canApproveFinalBarang() : canEditOperationalData();
  if (!allowed) return showToast("Role Anda tidak dapat mengubah status persetujuan barang", "error");
  const currentItems = getCurrentBarangItems();
  const item = currentItems.find((barang) => String(barang.id) === String(id));
  if (!item) return;

  const updatedItem = { ...item, [statusField]: "ACC" };
  const isAccountantApproval =
    window.appState.access?.role === USER_ROLES.ACCOUNTANT &&
    statusField === "statusSuperAdmin";
  if (
    isAccountantApproval &&
    !isOperationalPage() &&
    window.appState.kitchenSettings?.approvedItemStockMode === "automatic"
  ) {
    try {
      const itemRef = doc(db, getCurrentBarangCollection(), String(id));
      const inventoryId = getInventoryDocumentId(item.nama || item.name || "Barang", item.satuan || "unit");
      const inventoryRef = doc(db, "inventory_items", inventoryId);
      const result = await runTransaction(db, async (transaction) => {
        const freshItemSnapshot = await transaction.get(itemRef);
        if (!freshItemSnapshot.exists()) throw new Error("Barang tidak ditemukan lagi. Muat ulang data lalu coba lagi.");
        const freshItem = { id: freshItemSnapshot.id, ...freshItemSnapshot.data() };
        if (freshItem[statusField] === "ACC") throw new Error("Barang ini sudah disetujui akuntan.");
        const inventorySnapshot = await transaction.get(inventoryRef);
        const inventory = inventorySnapshot.exists() ? inventorySnapshot.data() : {};
        const sourceField = isOperationalPage() ? "sourceOperationalItemIds" : "sourcePlanningItemIds";
        const sourceIds = Array.isArray(inventory[sourceField]) ? inventory[sourceField].map(String) : [];
        const alreadyAdded = sourceIds.includes(String(id));
        const receivedQuantity = getItemReceivedQuantity(freshItem);
        const quantity = receivedQuantity > 0 ? receivedQuantity : Number(freshItem.kebutuhan || 0);
        if (!alreadyAdded && (!Number.isFinite(quantity) || quantity <= 0)) {
          throw new Error("Jumlah barang kosong. Isi kebutuhan atau catat penerimaan sebelum ACC otomatis.");
        }
        const stockBefore = Number(inventory.datang || 0);
        const stockAfter = alreadyAdded ? stockBefore : stockBefore + quantity;
        const now = new Date().toISOString();
        const nextItem = { ...freshItem, [statusField]: "ACC" };
        transaction.set(itemRef, { [statusField]: "ACC" }, { merge: true });
        if (!alreadyAdded) {
          transaction.set(inventoryRef, {
            nama: inventory.nama || freshItem.nama || freshItem.name || "Barang",
            tipe: inventory.tipe || freshItem.tipe || "Umum",
            satuan: inventory.satuan || freshItem.satuan || "unit",
            datang: stockAfter,
            [sourceField]: [...new Set([...sourceIds, String(id)])],
            stockHistory: [
              ...(Array.isArray(inventory.stockHistory) ? inventory.stockHistory : []),
              {
                type: "masuk",
                quantity,
                date: getLocalDateString(),
                note: "Stok masuk otomatis setelah ACC akuntan",
                stockBefore,
                stockAfter,
                sourceItemId: String(id),
                sourceCollection: getCurrentBarangCollection(),
                createdAt: now,
                createdBy: normalizeAccountEmail(window.appState.user?.email),
              },
            ],
          }, { merge: true });
        }
        return { item: nextItem, quantity: alreadyAdded ? 0 : quantity };
      });
      const index = currentItems.findIndex((barang) => String(barang.id) === String(id));
      if (index >= 0) currentItems[index] = result.item;
      renderBarangTable();
      updateDashboardMetrics();
      openDetailBarang(id);
      showToast(result.quantity
        ? `Barang di-ACC dan ${result.quantity} ${item.satuan || "unit"} ditambahkan ke stok`
        : "Barang di-ACC; stok sumber ini sudah pernah dicatat", "success");
      return;
    } catch (error) {
      showToast(error.message || "ACC dan pembaruan stok gagal disimpan", "error");
      return;
    }
  }
  try {
  if (statusField === "statusSuperAdmin" && !canEditOperationalData()) {
      const itemRef = doc(db, getCurrentBarangCollection(), String(id));
      await setDoc(itemRef, { statusSuperAdmin: "ACC" }, { merge: true });
    } else {
      await setDoc(
        doc(db, getCurrentBarangCollection(), String(id)),
        updatedItem,
      );
    }
  } catch (err) {
    const index = currentItems.findIndex(
      (barang) => String(barang.id) === String(id),
    );
    if (index >= 0) currentItems[index] = updatedItem;
    renderBarangTable();
    updateDashboardMetrics();
  }

  window.appState.selectedBarangId = item.id;
  renderBarangTable();
  updateDashboardMetrics();
  openDetailBarang(id);
  showToast("Data berhasil di-approve", "success");
};

window.openModalSupplier = function () {
  if (!canEditOperationalData()) return showToast("Role Anda tidak dapat mengubah data supplier", "error");
  document.getElementById("formSupplier").reset();
  document.getElementById("supplierId").value = "";
  document.getElementById("modalSupplierTitle").innerText =
    "Tambah Supplier Mitra";
  document.getElementById("modalSupplier").classList.remove("hidden");
};

window.closeModalSupplier = function () {
  document.getElementById("modalSupplier").classList.add("hidden");
};

window.editSupplier = function (id) {
  if (!canEditOperationalData()) return showToast("Role Anda tidak dapat mengubah data supplier", "error");
  const sup = window.appState.suppliers.find(
    (s) => String(s.id) === String(id),
  );
  if (!sup) return;

  document.getElementById("supplierId").value = sup.id;
  document.getElementById("inputNamaSupplier").value = sup.nama || "";
  document.getElementById("inputKontakSupplier").value = sup.kontak || "";
  document.getElementById("inputKategoriSupplier").value = sup.kategori || "";
  document.getElementById("inputAlamatSupplier").value = sup.alamat || "";
  document.getElementById("inputNamaBank").value = sup.namaBank || "";
  document.getElementById("inputNoRekening").value = sup.noRekening || "";
  document.getElementById("inputNamaRekening").value = sup.namaRekening || "";

  document.getElementById("modalSupplierTitle").innerText =
    "Edit Data Supplier";
  document.getElementById("modalSupplier").classList.remove("hidden");
};

window.saveSupplier = async function (e) {
  e.preventDefault();
  if (!canEditOperationalData()) return showToast("Role Anda tidak dapat mengubah data supplier", "error");
  const id = document.getElementById("supplierId").value || "s_" + Date.now();

  const data = {
    id,
    nama: document.getElementById("inputNamaSupplier").value,
    kontak: document.getElementById("inputKontakSupplier").value,
    kategori: document.getElementById("inputKategoriSupplier").value,
    alamat: document.getElementById("inputAlamatSupplier").value,
    namaBank: document.getElementById("inputNamaBank").value,
    noRekening: document.getElementById("inputNoRekening").value,
    namaRekening: document.getElementById("inputNamaRekening").value,
  };

  try {
    await setDoc(doc(db, "suppliers", id), data);
    showToast("Data supplier berhasil disimpan!", "success");
  } catch (err) {
    const idx = window.appState.suppliers.findIndex(
      (s) => String(s.id) === String(id),
    );
    if (idx >= 0) window.appState.suppliers[idx] = data;
    else window.appState.suppliers.unshift(data);
    renderSupplierTable();
    showToast("Supplier disimpan secara lokal", "info");
  }
  closeModalSupplier();
};

window.promptDelete = function (type, id, name) {
  if (type === "pm" && !canEditPM()) return showToast("Role Anda hanya dapat melihat data penerima manfaat", "error");
  if (["barang", "operasional", "supplier"].includes(type) && !canEditOperationalData()) return showToast("Role Anda tidak dapat mengubah data ini", "error");
  window.appState.pendingDelete = { type, id, name };
  document.getElementById("deleteConfirmText").innerText =
    `Apakah Anda yakin ingin menghapus ${type} "${name}"?`;
  document.getElementById("modalConfirmDelete").classList.remove("hidden");
  document.getElementById("modalConfirmDelete").classList.add("flex");
};

window.promptStockDelete = function (id) {
  if (!canEditOperationalData()) return showToast("Role Anda tidak dapat mengubah stok barang", "error");
  const item = window.appState.inventoryItems.find(
    (entry) => String(entry.id) === String(id),
  );
  if (!item) return;
  window.appState.pendingDelete = {
    type: "inventory_item",
    id: item.id,
    name: item.nama || item.name || "Barang",
  };
  document.getElementById("deleteConfirmText").innerText =
    `Hapus ${item.nama || item.name || "barang stok"} beserta saldo dan seluruh riwayatnya?`;
  document.getElementById("modalConfirmDelete").classList.remove("hidden");
  document.getElementById("modalConfirmDelete").classList.add("flex");
};

window.closeConfirmDelete = function () {
  document.getElementById("modalConfirmDelete").classList.add("hidden");
  window.appState.pendingDelete = null;
};

window.executePendingDelete = async function () {
  const pending = window.appState.pendingDelete;
  if (!pending) return;

  if (pending.type === "pm" && !canEditPM()) return showToast("Role Anda hanya dapat melihat data penerima manfaat", "error");
  if (["barang", "operasional", "supplier", "inventory_item"].includes(pending.type) && !canEditOperationalData()) return showToast("Role Anda tidak dapat mengubah data ini", "error");

  if (pending.type === "master_barang") {
    await window.executeMasterBarangDelete();
    return;
  }

  const confirmButton = document.getElementById("deleteConfirmBtn");
  setButtonLoading(confirmButton, true, "Menghapus...");

  const { type, id, name } = pending;
  const colName =
    type === "inventory_item"
      ? "inventory_items"
      : type === "barang"
        ? "mbg_items"
        : type === "operasional"
          ? "operational_items"
          : type === "supplier"
            ? "suppliers"
            : type === "pm"
              ? "pms"
              : type;

  try {
    await deleteDoc(doc(db, colName, String(id)));
    let deleteMessage = `${name} telah dihapus dari database`;
    if (type === "inventory_item") {
      window.appState.inventoryItems = window.appState.inventoryItems.filter(
        (item) => String(item.id) !== String(id),
      );
      renderStockTable();
      renderAdminPwaStock();
      renderAdminPwaDashboard();
    } else if (type === "barang") {
      window.appState.barang = window.appState.barang.filter(
        (item) => String(item.id) !== String(id),
      );
      renderBarangTable();
      renderStockTable();
      renderAdminPwaStock();
      renderAdminPwaDashboard();
    } else if (type === "operasional") {
      window.appState.barangOperasional =
        window.appState.barangOperasional.filter(
          (item) => String(item.id) !== String(id),
        );
      renderBarangTable();
    } else if (type === "pm") {
      window.appState.pms = window.appState.pms.filter(
        (pm) => String(pm.id) !== String(id),
      );
      renderPMCards();
      try {
        await persistDailyPMSnapshot(
          document.getElementById("pmHistoryDate")?.value ||
            getLocalDateString(),
        );
        deleteMessage = `${name} dihapus dan rekap harian diperbarui`;
      } catch (historyError) {
        console.warn("PM deleted, but daily recap failed:", historyError);
        deleteMessage = `${name} dihapus, tetapi rekap harian gagal diperbarui`;
      }
    }
    showToast(
      deleteMessage,
      type === "pm" && deleteMessage.includes("gagal") ? "error" : "success",
    );
  } catch (err) {
    if (type === "supplier") {
      window.appState.suppliers = window.appState.suppliers.filter(
        (s) => String(s.id) !== String(id),
      );
      renderSupplierTable();
    } else if (type === "pm") {
      window.appState.pms = window.appState.pms.filter(
        (pm) => String(pm.id) !== String(id),
      );
      renderPMCards();
    }
    if (type === "inventory_item")
      showToast(
        err.message || "Barang stok gagal dihapus dari database",
        "error",
      );
    else if (type === "barang" || type === "operasional")
      showToast(err.message || "Barang gagal dihapus dari database", "error");
    else showToast(`${name} dihapus secara lokal`, "info");
  } finally {
    setButtonLoading(confirmButton, false);
  }
  closeConfirmDelete();
  updateDashboardMetrics();
};

window.promptMasterBarangDelete = function (id) {
  if (!canEditOperationalData()) return showToast("Role Anda tidak dapat mengubah Master Barang", "error");
  const item = (window.appState.masterBarang || []).find(
    (entry) => String(entry.id) === String(id),
  );
  if (!item) return;
  window.appState.pendingDelete = {
    type: "master_barang",
    id: item.id,
    name: item.nama || item.name || "Barang",
  };
  const message = document.getElementById("masterBarangDeleteText");
  if (message)
    message.textContent = `Master “${item.nama || item.name || "Barang"}” akan dihapus dari daftar pilihan barang.`;
  const modal = document.getElementById("masterBarangDeleteModal");
  modal?.classList.remove("hidden");
  modal?.classList.add("flex");
};

window.closeMasterBarangDeleteModal = function () {
  const modal = document.getElementById("masterBarangDeleteModal");
  modal?.classList.add("hidden");
  modal?.classList.remove("flex");
  if (window.appState.pendingDelete?.type === "master_barang")
    window.appState.pendingDelete = null;
};

window.closeMasterBarangDeleteSuccessModal = function () {
  const modal = document.getElementById("masterBarangDeleteSuccessModal");
  modal?.classList.add("hidden");
  modal?.classList.remove("flex");
};

window.executeMasterBarangDelete = async function () {
  const pending = window.appState.pendingDelete;
  if (!pending || pending.type !== "master_barang") return;
  const button = document.getElementById("masterBarangDeleteButton");
  setButtonLoading(button, true, "Menghapus...");
  try {
    await deleteDoc(doc(db, "master_items", String(pending.id)));
    window.appState.masterBarang = (window.appState.masterBarang || []).filter(
      (item) => String(item.id) !== String(pending.id),
    );
    window.appState.pendingDelete = null;
    renderMasterBarangTable();
    window.refreshMasterBarangOptions?.();
    const title = document.getElementById("masterBarangDeleteSuccessTitle");
    const message = document.getElementById("masterBarangDeleteSuccessText");
    if (title) title.textContent = "Master barang dihapus";
    if (message)
      message.textContent = `“${pending.name}” berhasil dihapus dari Master Barang.`;
    const confirmModal = document.getElementById("masterBarangDeleteModal");
    confirmModal?.classList.add("hidden");
    confirmModal?.classList.remove("flex");
    const successModal = document.getElementById(
      "masterBarangDeleteSuccessModal",
    );
    successModal?.classList.remove("hidden");
    successModal?.classList.add("flex");
  } catch (error) {
    showToast(error.message || "Master barang gagal dihapus", "error");
  } finally {
    setButtonLoading(button, false);
  }
};

window.addEventListener("load", () => {
  setupGlobalSearch();
  setupDashboardSyncStatus();
  const adminPwaMode = new URLSearchParams(window.location.search).get("mode") === "admin";
  if (adminPwaMode && (document.getElementById("limbahTableBody") || document.getElementById("masterBarangTableBody"))) {
    document.body.classList.add("admin-pwa-shell", "admin-pwa-mini-page");
    document.body.classList.add(document.getElementById("limbahTableBody") ? "admin-pwa-mini-limbah" : "admin-pwa-mini-master");
    document.getElementById("sidebar")?.classList.add("hidden");
    document.getElementById("sidebarOverlay")?.classList.add("hidden");
    const appLayout = document.querySelector("body > .flex-1");
    appLayout?.classList.remove("lg:ml-64");
    const pageHeader = appLayout?.querySelector("header");
    pageHeader?.classList.add("admin-pwa-header");
    const pageMain = appLayout?.querySelector("main");
    pageMain?.classList.add("admin-pwa-mini-main");
    const embeddedAdminPage = new URLSearchParams(window.location.search).get("embed") === "1";
    if (embeddedAdminPage) {
      pageHeader?.classList.add("admin-pwa-embedded-header");
      if (pageHeader) pageHeader.style.display = "none";
      appLayout?.classList.add("admin-pwa-embedded-layout");
    } else {
      const bottomNav = document.createElement("nav");
      bottomNav.className = "admin-pwa-bottom-nav admin-pwa-mini-nav fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 px-2 pt-2 shadow-[0_-8px_24px_rgba(15,23,42,.08)] backdrop-blur";
      bottomNav.setAttribute("aria-label", "Navigasi Admin");
      bottomNav.innerHTML = `<div class="mx-auto grid max-w-3xl grid-cols-4 gap-1"><a class="admin-pwa-nav flex flex-col items-center justify-center gap-1 rounded-xl px-2 py-2 text-[10px] font-semibold text-slate-500" href="./admin-penerimaan.html?tab=dashboard"><i class="fa-solid fa-house text-base"></i><span>Dashboard</span></a><a class="admin-pwa-nav flex flex-col items-center justify-center gap-1 rounded-xl px-2 py-2 text-[10px] font-semibold text-slate-500" href="./admin-penerimaan.html?tab=arrival"><i class="fa-solid fa-truck-ramp-box text-base"></i><span>Barang Datang</span></a><a class="admin-pwa-nav flex flex-col items-center justify-center gap-1 rounded-xl px-2 py-2 text-[10px] font-semibold text-slate-500" href="./admin-penerimaan.html?tab=stock"><i class="fa-solid fa-boxes-stacked text-base"></i><span>Stok Barang</span></a><a class="admin-pwa-nav flex flex-col items-center justify-center gap-1 rounded-xl bg-sky-50 px-2 py-2 text-[10px] font-semibold text-sky-700" href="${document.getElementById("limbahTableBody") ? "./limbah.html?mode=admin" : "./master-barang.html?mode=admin"}" aria-current="page"><i class="fa-solid ${document.getElementById("limbahTableBody") ? "fa-recycle" : "fa-list-check"} text-base"></i><span>${document.getElementById("limbahTableBody") ? "Limbah" : "Master"}</span></a></div>`;
      document.body.append(bottomNav);
    }
  }

  if (isOperationalPage()) {
    document.title = "Kelola Operasional | MBG System";
    document.getElementById("pageTitle").textContent =
      "Kelola Barang Operasional";
    document.getElementById("pageSubTitle").textContent =
      "Data kebutuhan barang operasional seperti tali rafia, masker, tisu, dan lainnya";
    document.querySelector("main section h2").textContent =
      "Daftar Barang Operasional";
    document.querySelector("#inputNamaBarang").placeholder =
      "Contoh: Tali rafia, masker, tisu";
    document.querySelector(
      "#inputNamaBarang",
    ).previousElementSibling.textContent = "Nama Barang Operasional";
    document.querySelector(
      'button[onclick="openModalBarang()"] span',
    ).textContent = "Tambah Barang Operasional";
    document
      .querySelector('button[onclick="openRabModal()"]')
      ?.classList.add("hidden");
  }

  const now = new Date();
  const options = {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  };
  const currentDateElement = document.getElementById("currentDateStr");
  if (currentDateElement) {
    currentDateElement.innerText = now.toLocaleDateString("id-ID", options);
  }

  const adminDateFilter = document.getElementById("adminArrivalFilterDate");
  if (adminDateFilter && !adminDateFilter.value)
    adminDateFilter.value = getLocalDateString();

  const arrivalPhotoInput = document.getElementById("adminArrivalPhoto");
  const dropZone = document.getElementById("adminArrivalDropZone");
  const arrivalSubmitButton = document.getElementById(
    "adminArrivalSubmitButton",
  );
  let arrivalPhotoValidationRequest = 0;
  const applyArrivalPhoto = (photo) => {
    const preview = document.getElementById("adminArrivalPhotoPreview");
    const photoName = document.getElementById("adminArrivalPhotoName");
    const validation = document.getElementById("adminArrivalPhotoValidation");
    const requestId = ++arrivalPhotoValidationRequest;
    if (arrivalSubmitButton) arrivalSubmitButton.disabled = true;
    if (adminArrivalPhotoPreviewUrl) {
      URL.revokeObjectURL(adminArrivalPhotoPreviewUrl);
      adminArrivalPhotoPreviewUrl = null;
    }
    if (!photo || !preview) {
      preview?.classList.add("hidden");
      if (photoName)
        photoName.textContent = "JPG, PNG, atau WebP  -  Maksimal 20 MB";
      if (validation)
        validation.textContent =
          "Pilih foto JPG, PNG, atau WebP. Foto harus lolos validasi dan kompresi sebelum disimpan.";
      return;
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(photo.type)) {
      showToast("Pilih file gambar JPG, PNG, atau WebP", "error");
      arrivalPhotoInput.value = "";
      preview.classList.add("hidden");
      if (validation)
        validation.textContent =
          "Format tidak didukung. Gunakan foto JPG, PNG, atau WebP.";
      return;
    }
    if (photo.size > 20 * 1024 * 1024) {
      showToast("Ukuran foto asli maksimal 20 MB", "error");
      arrivalPhotoInput.value = "";
      preview.classList.add("hidden");
      if (validation)
        validation.textContent = "Foto terlalu besar. Maksimal 20 MB.";
      return;
    }
    const transfer = new DataTransfer();
    transfer.items.add(photo);
    arrivalPhotoInput.files = transfer.files;
    adminArrivalPhotoPreviewUrl = URL.createObjectURL(photo);
    preview.src = adminArrivalPhotoPreviewUrl;
    preview.classList.remove("hidden");
    if (photoName) photoName.textContent = photo.name;
    if (validation)
      validation.innerHTML =
        '<i class="fa-solid fa-spinner fa-spin mr-1"></i>Memvalidasi dan mengompres foto...';
    compressArrivalPhoto(photo)
      .then((compressed) => {
        if (requestId !== arrivalPhotoValidationRequest) return;
        if (validation)
          validation.innerHTML = `<i class="fa-solid fa-circle-check mr-1 text-emerald-600"></i>Foto valid  -  Asli ${formatFileSize(photo.size)}  -  Setelah kompresi ${formatFileSize(compressed.sizeBytes)}  -  ${compressed.width}×${compressed.height}px`;
        if (arrivalSubmitButton) arrivalSubmitButton.disabled = false;
      })
      .catch((error) => {
        if (requestId !== arrivalPhotoValidationRequest) return;
        if (validation)
          validation.innerHTML = `<i class="fa-solid fa-circle-exclamation mr-1 text-rose-600"></i>${escapeHtml(error.message || "Foto gagal divalidasi")}`;
        if (arrivalSubmitButton) arrivalSubmitButton.disabled = true;
      });
  };
  arrivalPhotoInput?.addEventListener("change", () => {
    applyArrivalPhoto(arrivalPhotoInput.files?.[0]);
  });
  ["dragenter", "dragover"].forEach((eventName) =>
    dropZone?.addEventListener(eventName, (event) => {
      event.preventDefault();
      dropZone.classList.add("border-sky-500", "bg-sky-50");
    }),
  );
  ["dragleave", "drop"].forEach((eventName) =>
    dropZone?.addEventListener(eventName, (event) => {
      event.preventDefault();
      dropZone.classList.remove("border-sky-500", "bg-sky-50");
    }),
  );
  dropZone?.addEventListener("drop", (event) => {
    const photo = [...(event.dataTransfer?.files || [])].find((file) =>
      file.type.startsWith("image/"),
    );
    if (!photo) {
      showToast("Seret file gambar ke area foto", "error");
      return;
    }
    applyArrivalPhoto(photo);
  });
  arrivalPhotoInput?.closest("form")?.addEventListener("reset", () => {
    arrivalPhotoValidationRequest++;
    if (arrivalSubmitButton) arrivalSubmitButton.disabled = false;
    document
      .getElementById("adminArrivalPhotoValidation")
      ?.classList.remove("text-rose-600", "text-emerald-700");
  });

  setupInstallPrompt();
  renderFirebaseInfo();
  renderDriveQuota();
  window.showAdminPwaTab?.("dashboard");
  const requestedAdminTab = new URLSearchParams(window.location.search).get("tab");
  if (["dashboard", "arrival", "stock", "poster", "profile", "waste", "master", "berita-acara"].includes(requestedAdminTab)) {
    window.showAdminPwaTab?.(requestedAdminTab);
  }
  if (
    (window.location.pathname.split("/").pop() || "index.html") === "index.html" &&
    new URLSearchParams(window.location.search).get("view") === "applications"
  ) {
    window.switchView("applications");
  }

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker
      .register("./sw.js", { updateViaCache: "none" })
      .catch(() => {});
  }
});

