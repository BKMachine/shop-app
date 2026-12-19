import { useCustomerStore } from '@/stores/customer_store';
import { usePartImagesStore } from '@/stores/part_images_store';
import { useSupplierStore } from '@/stores/supplier_store';
import { useVendorStore } from '@/stores/vendor_store';

type Id = string | null | undefined;

/**
 * The picture for a record, with a fallback when it has none of its own, so a list of mixed records
 * can be read at a glance. Each returns '' when there is nothing to show.
 */
export function useRecordImages() {
  const partImages = usePartImagesStore();
  const customerStore = useCustomerStore();
  const supplierStore = useSupplierStore();
  const vendorStore = useVendorStore();

  return {
    /** The part's image, else its nearest pictured assembly's. */
    part: (partId: Id, img?: string | null) => partImages.resolve(partId, img),
    /** The job's part image (else its assembly's). */
    job: (jobId: Id) => partImages.resolveJob(jobId),
    /** The tool's image, else its vendor's logo. */
    tool: (img: string | null | undefined, vendorId: Id) =>
      img?.trim() || vendorStore.vendors.find((vendor) => vendor._id === vendorId)?.logo || '',
    customer: (customerId: Id) =>
      customerStore.customers.find((customer) => customer._id === customerId)?.logo || '',
    supplier: (supplierId: Id) =>
      supplierStore.suppliers.find((supplier) => supplier._id === supplierId)?.logo || '',
    vendor: (vendorId: Id) =>
      vendorStore.vendors.find((vendor) => vendor._id === vendorId)?.logo || '',
  };
}
