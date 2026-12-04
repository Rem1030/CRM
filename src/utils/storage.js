const DB_NAME = 'ledgergrid_ops_db';
const DB_VERSION = 3;
const STORE_NAME = 'report_batches';
const PROFILE_STORE = 'user_profile';
const PERSONAL_FILES_STORE = 'personal_files';

function openDatabase() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = req.result;
      if (db.objectStoreNames.contains(STORE_NAME) && event.oldVersion < 2) {
        db.deleteObjectStore(STORE_NAME);
      }
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(PROFILE_STORE)) {
        db.createObjectStore(PROFILE_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(PERSONAL_FILES_STORE)) {
        db.createObjectStore(PERSONAL_FILES_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveBatchToDb(batch) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(batch);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getAllBatchesFromDb() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => {
      const list = req.result || [];
      list.sort((a, b) => String(b.uploadedAt || '').localeCompare(String(a.uploadedAt || '')));
      resolve(list);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function deleteBatchFromDb(id) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export const DEFAULT_USER_PROFILE = {
  id: 'primary_user',
  fullName: '',
  role: '',
  department: '',
  email: '',
  phone: '',
  employeeId: '',
  notes: '',
  photoDataUrl: '',
  updatedAt: '',
};

export async function getUserProfileFromDb() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PROFILE_STORE, 'readonly');
    const req = tx.objectStore(PROFILE_STORE).get('primary_user');
    req.onsuccess = () => resolve(req.result || { ...DEFAULT_USER_PROFILE });
    req.onerror = () => reject(req.error);
  });
}

export async function saveUserProfileToDb(profile) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PROFILE_STORE, 'readwrite');
    tx.objectStore(PROFILE_STORE).put({ ...profile, id: 'primary_user' });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getAllPersonalFilesFromDb() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PERSONAL_FILES_STORE, 'readonly');
    const req = tx.objectStore(PERSONAL_FILES_STORE).getAll();
    req.onsuccess = () => {
      const list = req.result || [];
      list.sort((a, b) => String(b.uploadedAt || '').localeCompare(String(a.uploadedAt || '')));
      resolve(list);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function savePersonalFileToDb(file) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PERSONAL_FILES_STORE, 'readwrite');
    tx.objectStore(PERSONAL_FILES_STORE).put(file);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deletePersonalFileFromDb(id) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PERSONAL_FILES_STORE, 'readwrite');
    tx.objectStore(PERSONAL_FILES_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
