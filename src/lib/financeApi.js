import { API_BASE_URL, apiFetch } from './api.js';
import { createFinanceApi, validateReceiptFileMeta } from './financeHelpers.js';
import { getAccessToken } from './supabase.js';

export * from './financeHelpers.js';

export function readFileAsBase64(file) {
  const validationError = validateReceiptFileMeta(file);
  if (validationError) {
    return Promise.reject(new Error(validationError));
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string' || !reader.result) {
        reject(new Error('Could not read the selected file.'));
        return;
      }
      resolve(reader.result);
    };
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(file);
  });
}

export const financeApi = createFinanceApi({
  request: apiFetch,
  getToken: getAccessToken,
  apiBaseUrl: API_BASE_URL,
});
