import { getErrorMessage } from '@/lib/errors';
import axios, { isDeviceAccessHandled } from './axios';
import { toastError, toastSuccess } from './vue-toast-notification';

function openPdfPreview(blob: Blob) {
  const previewUrl = URL.createObjectURL(blob);
  const previewWindow = window.open(previewUrl, '_blank');

  if (!previewWindow) {
    window.location.assign(previewUrl);
  } else {
    previewWindow.addEventListener('beforeunload', () => {
      URL.revokeObjectURL(previewUrl);
    });
  }
}

async function printLocation(data: PrintLocationBody) {
  if (!data.loc || !data.pos) return;
  const response = await axios.post('/print/location', data, { responseType: 'blob' });
  openPdfPreview(response.data);
  return response;
}

async function printItem(data: PrintItemBody) {
  await axios
    .post('/print/item', data, { responseType: 'blob' })
    .then((response) => {
      if (import.meta.env.DEV) openPdfPreview(response.data);
      toastSuccess('Sent to printer!');
    })
    .catch((error) => {
      console.error('Error printing item label:', error);
      toastError('Failed to print item label.');
    });
}

async function openJobTraveler(jobId: string) {
  if (!jobId) return;

  try {
    const response = await axios.get(`/print/jobs/${jobId}/traveler`, { responseType: 'blob' });
    openPdfPreview(response.data);
    return response;
  } catch (error) {
    console.error('Error opening job traveler:', error);
    if (!isDeviceAccessHandled(error)) {
      toastError(`Couldn't open the traveler: ${getErrorMessage(error, 'unknown error')}`);
    }
    return undefined;
  }
}

export default {
  openJobTraveler,
  printLocation,
  printItem,
};
