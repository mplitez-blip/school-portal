import type { Category, PortalPayload, Resource, Subcategory } from '../shared';
import {
  createCategory,
  createFileResource,
  createLinkResource,
  createSubcategory,
  deleteCategory,
  deleteResource,
  deleteResourceThumbnail,
  deleteSubcategory,
  formatFileSize,
  reorderCategories,
  reorderSubcategories,
  replaceResourceFile,
  resolveApiAssetUrl,
  updateCategory,
  updateResource,
  updateSubcategory,
  uploadResourceThumbnail,
} from './api';

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const MAX_THUMB_BYTES = 5 * 1024 * 1024;
const ALLOWED_THUMB_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);

export type PortalDeleteTarget =
  | { kind: 'resource'; item: Resource }
  | { kind: 'category'; item: Category }
  | { kind: 'subcategory'; item: Subcategory; parentName: string };

export type PortalTaxonomyMode =
  | { kind: 'add-category' }
  | { kind: 'rename-category'; item: Category }
  | { kind: 'add-subcategory'; parent: Category }
  | { kind: 'rename-subcategory'; item: Subcategory; parentName: string };

export interface PortalAdminCallbacks {
  getToken: () => string | null;
  getPortalData: () => PortalPayload | null;
  getActiveViewKey: () => string;
  setActiveViewKey: (viewKey: string) => void;
  ensureCategoryExpanded: (categoryId: string) => void;
  reloadPortal: () => Promise<void>;
  showBanner: (message: string, kind: 'success' | 'error') => void;
}

export interface PortalAdminController {
  openAddResourceModal: (presetCategoryId?: string, presetSubcategoryId?: string | null) => void;
  openEditResourceModal: (resource: Resource) => void;
  openTaxonomyModal: (mode: PortalTaxonomyMode) => void;
  openDeleteModal: (target: PortalDeleteTarget) => void;
  togglePin: (resource: Resource) => Promise<void>;
  saveCategoryOrder: (nextIds: string[], focusKey?: string) => Promise<void>;
  saveSubcategoryOrder: (
    categoryId: string,
    categoryName: string,
    nextIds: string[],
    focusKey?: string
  ) => Promise<void>;
}

export function createPortalAdminController(callbacks: PortalAdminCallbacks): PortalAdminController {
  // Resource modal elements
  const resDialog = document.getElementById('portal-resource-dialog') as HTMLDialogElement;
  const resDialogTitle = document.getElementById('portal-res-dialog-title') as HTMLHeadingElement;
  const resDialogError = document.getElementById('portal-res-dialog-error') as HTMLDivElement;
  const resForm = document.getElementById('portal-res-form') as HTMLFormElement;
  const resTypeGroup = document.getElementById('portal-res-type-group') as HTMLFieldSetElement;
  const resTypeLink = document.getElementById('portal-res-type-link') as HTMLInputElement;
  const resTypeFile = document.getElementById('portal-res-type-file') as HTMLInputElement;
  const resCategorySelect = document.getElementById('portal-res-category') as HTMLSelectElement;
  const resSubcategoryGroup = document.getElementById('portal-res-subcat-group') as HTMLDivElement;
  const resSubcategorySelect = document.getElementById('portal-res-subcategory') as HTMLSelectElement;
  const resTitleInput = document.getElementById('portal-res-title') as HTMLInputElement;
  const resDescInput = document.getElementById('portal-res-desc') as HTMLInputElement;
  const resUrlGroup = document.getElementById('portal-res-url-group') as HTMLDivElement;
  const resUrlInput = document.getElementById('portal-res-url') as HTMLInputElement;
  const resFileGroup = document.getElementById('portal-res-file-group') as HTMLDivElement;
  const resFileLabel = document.getElementById('portal-res-file-label') as HTMLLabelElement;
  const resCurrentFileMeta = document.getElementById('portal-res-current-file') as HTMLParagraphElement;
  const resFileInput = document.getElementById('portal-res-file') as HTMLInputElement;
  const resFileErrorText = document.getElementById('portal-res-file-error-text') as HTMLSpanElement;
  const resThumbInput = document.getElementById('portal-res-thumb') as HTMLInputElement;
  const resThumbPreview = document.getElementById('portal-res-thumb-preview') as HTMLImageElement;
  const resThumbStatus = document.getElementById('portal-res-thumb-status') as HTMLParagraphElement;
  const resThumbClearBtn = document.getElementById('portal-res-thumb-clear') as HTMLButtonElement;
  const resThumbErrorText = document.getElementById('portal-res-thumb-error-text') as HTMLSpanElement;
  const resPinnedInput = document.getElementById('portal-res-pinned') as HTMLInputElement;
  const resCancelBtn = document.getElementById('portal-res-cancel') as HTMLButtonElement;
  const resSaveBtn = document.getElementById('portal-res-save') as HTMLButtonElement;

  // Taxonomy modal elements
  const taxDialog = document.getElementById('portal-taxonomy-dialog') as HTMLDialogElement;
  const taxTitle = document.getElementById('portal-tax-dialog-title') as HTMLHeadingElement;
  const taxContext = document.getElementById('portal-tax-context') as HTMLParagraphElement;
  const taxError = document.getElementById('portal-tax-error') as HTMLDivElement;
  const taxForm = document.getElementById('portal-tax-form') as HTMLFormElement;
  const taxNameLabel = document.getElementById('portal-tax-name-label') as HTMLLabelElement;
  const taxNameInput = document.getElementById('portal-tax-name') as HTMLInputElement;
  const taxDescInput = document.getElementById('portal-tax-desc') as HTMLInputElement;
  const taxCancelBtn = document.getElementById('portal-tax-cancel') as HTMLButtonElement;
  const taxSaveBtn = document.getElementById('portal-tax-save') as HTMLButtonElement;

  // Delete confirmation modal elements
  const delDialog = document.getElementById('portal-delete-dialog') as HTMLDialogElement;
  const delTitle = document.getElementById('portal-del-title') as HTMLHeadingElement;
  const delMessage = document.getElementById('portal-del-message') as HTMLParagraphElement;
  const delConfirmBtn = document.getElementById('portal-del-confirm') as HTMLButtonElement;

  let editingResource: Resource | null = null;
  let existingThumbUrl: string | null = null;
  let thumbObjectUrl: string | null = null;
  let removeThumbRequested = false;
  let activeTaxonomyMode: PortalTaxonomyMode | null = null;
  let pendingDelete: PortalDeleteTarget | null = null;
  let isReordering = false;

  function showDialogError(el: HTMLDivElement, msg: string): void {
    el.textContent = msg;
    el.hidden = false;
  }

  function revokeThumbUrl(): void {
    if (thumbObjectUrl) {
      URL.revokeObjectURL(thumbObjectUrl);
      thumbObjectUrl = null;
    }
  }

  function populateCategorySelect(selectedCatId?: string): string {
    const categories = callbacks.getPortalData()?.categories || [];
    const chosen =
      selectedCatId && categories.some((c) => c.id === selectedCatId)
        ? selectedCatId
        : categories[0]?.id || '';

    const opts = categories.map((cat) => {
      const opt = document.createElement('option');
      opt.value = cat.id;
      opt.textContent = cat.name;
      opt.selected = cat.id === chosen;
      return opt;
    });

    resCategorySelect.replaceChildren(...opts);
    return chosen;
  }

  function populateSubcategorySelect(categoryId: string, selectedSubId?: string | null): void {
    const subs = (callbacks.getPortalData()?.subcategories || []).filter((s) => s.categoryId === categoryId);
    if (subs.length === 0) {
      resSubcategoryGroup.hidden = true;
      resSubcategorySelect.replaceChildren();
      return;
    }

    resSubcategoryGroup.hidden = false;
    const valid = selectedSubId && subs.some((s) => s.id === selectedSubId) ? selectedSubId : '';
    const opts = [{ value: '', label: 'General (No subcategory)' }, ...subs.map((s) => ({ value: s.id, label: s.name }))].map(
      (choice) => {
        const opt = document.createElement('option');
        opt.value = choice.value;
        opt.textContent = choice.label;
        opt.selected = choice.value === valid;
        return opt;
      }
    );
    resSubcategorySelect.replaceChildren(...opts);
  }

  function syncResourceFields(): void {
    const isEditing = Boolean(editingResource);
    const isFile = isEditing ? editingResource?.type === 'file' : resTypeFile.checked;

    resTypeGroup.hidden = isEditing;
    resUrlGroup.hidden = isFile;
    resUrlInput.required = !isFile;

    resFileGroup.hidden = !isFile;
    resFileInput.required = isFile && !isEditing;

    if (isFile) {
      if (isEditing) {
        resFileLabel.textContent = 'Replace Uploaded File (Optional)';
      } else {
        resFileLabel.replaceChildren(
          document.createTextNode('Choose File to Upload '),
          Object.assign(document.createElement('span'), { textContent: '*' })
        );
        resFileLabel.lastElementChild?.setAttribute('aria-hidden', 'true');
      }
    } else {
      resFileInput.setCustomValidity('');
    }
  }

  function validateResourceFile(): void {
    const file = resFileInput.files?.[0];
    if (!file) {
      resFileInput.setCustomValidity('');
      resFileErrorText.textContent = 'Please choose a file to upload (max 25 MB).';
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      const msg = 'File is too large. Maximum upload size is 25 MB.';
      resFileInput.setCustomValidity(msg);
      resFileErrorText.textContent = msg;
    } else {
      resFileInput.setCustomValidity('');
      resFileErrorText.textContent = 'Please choose a file to upload (max 25 MB).';
    }
  }

  function syncThumbUI(): void {
    revokeThumbUrl();
    const file = resThumbInput.files?.[0];
    if (!file) {
      resThumbInput.setCustomValidity('');
      resThumbErrorText.textContent = 'Please choose a PNG, JPG, or WebP image up to 5 MB.';

      const shownExisting = removeThumbRequested ? null : existingThumbUrl;
      if (shownExisting) {
        resThumbPreview.src = shownExisting;
        resThumbPreview.hidden = false;
        resThumbStatus.textContent = 'Current screenshot saved — choose a new image to replace';
        resThumbClearBtn.hidden = false;
      } else {
        resThumbPreview.removeAttribute('src');
        resThumbPreview.hidden = true;
        resThumbStatus.textContent = 'Optional PNG, JPG, or WebP screenshot (max 5 MB)';
        resThumbClearBtn.hidden = true;
      }
      return;
    }

    let errMsg = '';
    if (!ALLOWED_THUMB_MIMES.has(file.type.toLowerCase())) {
      errMsg = 'Unsupported file type. Please choose a PNG, JPG, or WebP screenshot.';
    } else if (file.size > MAX_THUMB_BYTES) {
      errMsg = 'Screenshot image is too large. Maximum size is 5 MB.';
    }

    resThumbInput.setCustomValidity(errMsg);
    resThumbErrorText.textContent = errMsg || 'Please choose a PNG, JPG, or WebP image up to 5 MB.';
    resThumbClearBtn.hidden = false;

    if (!errMsg) {
      thumbObjectUrl = URL.createObjectURL(file);
      resThumbPreview.src = thumbObjectUrl;
      resThumbPreview.hidden = false;
      const sizeLabel = formatFileSize(file.size);
      resThumbStatus.textContent = sizeLabel ? `Selected: ${file.name} (${sizeLabel})` : `Selected: ${file.name}`;
    } else {
      resThumbPreview.hidden = true;
      resThumbStatus.textContent = errMsg;
    }
  }

  resTypeLink.addEventListener('change', syncResourceFields);
  resTypeFile.addEventListener('change', syncResourceFields);
  resCategorySelect.addEventListener('change', () => {
    populateSubcategorySelect(resCategorySelect.value, null);
  });
  resFileInput.addEventListener('change', validateResourceFile);
  resThumbInput.addEventListener('change', () => {
    if (resThumbInput.files?.[0]) {
      removeThumbRequested = false;
    }
    syncThumbUI();
  });
  resThumbClearBtn.addEventListener('click', () => {
    if (resThumbInput.files?.[0]) {
      resThumbInput.value = '';
    } else if (existingThumbUrl) {
      removeThumbRequested = true;
    }
    syncThumbUI();
  });

  resCancelBtn.addEventListener('click', () => resDialog.close());
  resDialog.addEventListener('close', () => {
    revokeThumbUrl();
    editingResource = null;
  });

  resForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const token = callbacks.getToken();
    if (!token) return;
    resDialogError.hidden = true;
    validateResourceFile();

    if (!resForm.checkValidity()) {
      resForm.querySelector<HTMLElement>(':invalid')?.focus();
      return;
    }

    const categoryId = resCategorySelect.value;
    const subcategoryId = !resSubcategoryGroup.hidden ? resSubcategorySelect.value || null : null;
    const title = resTitleInput.value.trim();
    const description = resDescInput.value.trim();
    const isPinned = resPinnedInput.checked;
    const thumbFile = resThumbInput.files?.[0] || null;

    resSaveBtn.disabled = true;
    try {
      if (editingResource) {
        const replacementFile = editingResource.type === 'file' ? resFileInput.files?.[0] || null : null;
        await updateResource(token, editingResource.id, {
          categoryId,
          subcategoryId,
          title,
          description,
          url: editingResource.type === 'link' ? resUrlInput.value.trim() : undefined,
          isPinned,
        });

        if (replacementFile) {
          await replaceResourceFile(token, editingResource.id, replacementFile);
        }
        if (thumbFile) {
          await uploadResourceThumbnail(token, editingResource.id, thumbFile);
        } else if (removeThumbRequested && existingThumbUrl) {
          await deleteResourceThumbnail(token, editingResource.id);
        }

        resDialog.close();
        await callbacks.reloadPortal();
        callbacks.showBanner(
          replacementFile ? `Updated "${title}" and replaced file.` : `Saved changes to "${title}".`,
          'success'
        );
      } else {
        let createdId: string | null = null;
        if (resTypeFile.checked) {
          const file = resFileInput.files?.[0];
          if (!file) {
            resFileInput.focus();
            return;
          }
          const formData = new FormData();
          formData.append('categoryId', categoryId);
          if (subcategoryId) formData.append('subcategoryId', subcategoryId);
          formData.append('title', title);
          formData.append('description', description);
          formData.append('isPinned', String(isPinned));
          formData.append('file', file);
          const created = await createFileResource(token, formData);
          createdId = created.resource?.id || null;
        } else {
          const created = await createLinkResource(token, {
            categoryId,
            subcategoryId,
            title,
            description,
            url: resUrlInput.value.trim(),
            isPinned,
          });
          createdId = created.resource?.id || null;
        }

        if (createdId && thumbFile) {
          await uploadResourceThumbnail(token, createdId, thumbFile);
        }

        resDialog.close();
        await callbacks.reloadPortal();
        callbacks.showBanner(`Added "${title}" to the portal.`, 'success');
      }
    } catch (err) {
      showDialogError(resDialogError, err instanceof Error ? err.message : 'Could not save resource.');
    } finally {
      resSaveBtn.disabled = false;
    }
  });

  // Taxonomy modal wiring
  taxCancelBtn.addEventListener('click', () => taxDialog.close());
  taxDialog.addEventListener('close', () => {
    activeTaxonomyMode = null;
  });

  taxForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const token = callbacks.getToken();
    if (!token || !activeTaxonomyMode) return;
    taxError.hidden = true;

    if (!taxForm.checkValidity()) {
      taxForm.querySelector<HTMLElement>(':invalid')?.focus();
      return;
    }

    const mode = activeTaxonomyMode;
    const name = taxNameInput.value.trim();
    const description = taxDescInput.value.trim();

    taxSaveBtn.disabled = true;
    try {
      if (mode.kind === 'add-category') {
        const created = await createCategory(token, { name, description });
        taxDialog.close();
        callbacks.setActiveViewKey(`cat:${created.category.id}`);
        await callbacks.reloadPortal();
        callbacks.showBanner(`Category "${created.category.name}" added.`, 'success');
      } else if (mode.kind === 'rename-category') {
        const updated = await updateCategory(token, mode.item.id, { name, description });
        taxDialog.close();
        await callbacks.reloadPortal();
        callbacks.showBanner(`Category renamed to "${updated.category.name}".`, 'success');
      } else if (mode.kind === 'add-subcategory') {
        const created = await createSubcategory(token, {
          categoryId: mode.parent.id,
          name,
          description,
        });
        taxDialog.close();
        callbacks.ensureCategoryExpanded(mode.parent.id);
        callbacks.setActiveViewKey(`sub:${mode.parent.id}:${created.subcategory.id}`);
        await callbacks.reloadPortal();
        callbacks.showBanner(`Subcategory "${created.subcategory.name}" added under "${mode.parent.name}".`, 'success');
      } else {
        const updated = await updateSubcategory(token, mode.item.id, { name, description });
        taxDialog.close();
        await callbacks.reloadPortal();
        callbacks.showBanner(`Subcategory renamed to "${updated.subcategory.name}".`, 'success');
      }
    } catch (err) {
      showDialogError(taxError, err instanceof Error ? err.message : 'Could not save changes.');
    } finally {
      taxSaveBtn.disabled = false;
    }
  });

  // Delete confirmation modal wiring
  delDialog.addEventListener('close', async () => {
    const choice = delDialog.returnValue;
    delDialog.returnValue = '';

    const token = callbacks.getToken();
    if (choice !== 'confirm' || !pendingDelete || !token) {
      pendingDelete = null;
      return;
    }

    const target = pendingDelete;
    pendingDelete = null;

    try {
      if (target.kind === 'resource') {
        await deleteResource(token, target.item.id);
        await callbacks.reloadPortal();
        callbacks.showBanner(`Deleted "${target.item.title}".`, 'success');
      } else if (target.kind === 'category') {
        await deleteCategory(token, target.item.id);
        const cur = callbacks.getActiveViewKey();
        if (cur === `cat:${target.item.id}` || cur.startsWith(`sub:${target.item.id}:`)) {
          callbacks.setActiveViewKey('all');
        }
        await callbacks.reloadPortal();
        callbacks.showBanner(`Deleted category "${target.item.name}".`, 'success');
      } else {
        await deleteSubcategory(token, target.item.id);
        const cur = callbacks.getActiveViewKey();
        if (cur === `sub:${target.item.categoryId}:${target.item.id}`) {
          callbacks.setActiveViewKey(`cat:${target.item.categoryId}`);
        }
        await callbacks.reloadPortal();
        callbacks.showBanner(
          `Removed subcategory "${target.item.name}". Its resources remain under "${target.parentName}".`,
          'success'
        );
      }
    } catch (err) {
      callbacks.showBanner(err instanceof Error ? err.message : 'Could not delete item.', 'error');
    }
  });

  function openAddResourceModal(presetCategoryId?: string, presetSubcategoryId?: string | null): void {
    const data = callbacks.getPortalData();
    if (!data || data.categories.length === 0) {
      callbacks.showBanner('Create at least one category before adding a resource.', 'error');
      return;
    }

    editingResource = null;
    resForm.reset();
    resDialogError.hidden = true;
    resDialogTitle.textContent = 'Add Link or Upload File';
    resSaveBtn.textContent = 'Add to Portal';
    resTypeLink.checked = true;
    resTypeFile.checked = false;

    let catId = presetCategoryId;
    let subId = presetSubcategoryId ?? null;
    if (!catId) {
      const view = callbacks.getActiveViewKey();
      if (view.startsWith('cat:')) {
        catId = view.slice('cat:'.length);
      } else if (view.startsWith('sub:')) {
        const [, vCat, vSub] = view.split(':');
        catId = vCat;
        subId = vSub;
      }
    }

    const chosenCat = populateCategorySelect(catId);
    populateSubcategorySelect(chosenCat, subId);

    resCurrentFileMeta.hidden = true;
    resCurrentFileMeta.textContent = '';
    resFileInput.value = '';
    resThumbInput.value = '';
    existingThumbUrl = null;
    removeThumbRequested = false;
    syncResourceFields();
    syncThumbUI();

    resDialog.showModal();
    resTitleInput.focus();
  }

  function openEditResourceModal(resource: Resource): void {
    editingResource = resource;
    resForm.reset();
    resDialogError.hidden = true;
    resDialogTitle.textContent = 'Edit Resource';
    resSaveBtn.textContent = 'Save Changes';

    const chosenCat = populateCategorySelect(resource.categoryId);
    populateSubcategorySelect(chosenCat, resource.subcategoryId);

    resTitleInput.value = resource.title;
    resDescInput.value = resource.description || '';
    resUrlInput.value = resource.url || '';
    resPinnedInput.checked = resource.isPinned;

    resFileInput.value = '';
    if (resource.type === 'file') {
      const size = formatFileSize(resource.fileSize);
      const label = size ? `${resource.fileName} (${size})` : resource.fileName || 'Uploaded file';
      resCurrentFileMeta.textContent = `Current file: ${label}`;
      resCurrentFileMeta.hidden = false;
    } else {
      resCurrentFileMeta.hidden = true;
      resCurrentFileMeta.textContent = '';
    }

    resThumbInput.value = '';
    existingThumbUrl = resolveApiAssetUrl(resource.thumbnailUrl);
    removeThumbRequested = false;
    syncResourceFields();
    syncThumbUI();

    resDialog.showModal();
    resTitleInput.focus();
  }

  function openTaxonomyModal(mode: PortalTaxonomyMode): void {
    activeTaxonomyMode = mode;
    taxForm.reset();
    taxError.hidden = true;

    const setRequiredLabel = (text: string) => {
      taxNameLabel.replaceChildren(
        document.createTextNode(`${text} `),
        Object.assign(document.createElement('span'), { textContent: '*' })
      );
      taxNameLabel.lastElementChild?.setAttribute('aria-hidden', 'true');
    };

    if (mode.kind === 'add-category') {
      taxTitle.textContent = 'Add Category';
      taxContext.hidden = true;
      taxContext.textContent = '';
      setRequiredLabel('Category Name');
      taxNameInput.value = '';
      taxDescInput.value = '';
      taxSaveBtn.textContent = 'Add Category';
    } else if (mode.kind === 'rename-category') {
      taxTitle.textContent = 'Rename Category';
      taxContext.hidden = true;
      taxContext.textContent = '';
      setRequiredLabel('Category Name');
      taxNameInput.value = mode.item.name;
      taxDescInput.value = mode.item.description || '';
      taxSaveBtn.textContent = 'Save Name';
    } else if (mode.kind === 'add-subcategory') {
      taxTitle.textContent = 'Add Subcategory';
      taxContext.textContent = `Parent category: ${mode.parent.name}`;
      taxContext.hidden = false;
      setRequiredLabel('Subcategory Name');
      taxNameInput.value = '';
      taxDescInput.value = '';
      taxSaveBtn.textContent = 'Add Subcategory';
    } else {
      taxTitle.textContent = 'Rename Subcategory';
      taxContext.textContent = `Parent category: ${mode.parentName}`;
      taxContext.hidden = false;
      setRequiredLabel('Subcategory Name');
      taxNameInput.value = mode.item.name;
      taxDescInput.value = mode.item.description || '';
      taxSaveBtn.textContent = 'Save Name';
    }

    taxDialog.showModal();
    if (mode.kind === 'rename-category' || mode.kind === 'rename-subcategory') {
      taxNameInput.select();
    } else {
      taxNameInput.focus();
    }
  }

  function openDeleteModal(target: PortalDeleteTarget): void {
    pendingDelete = target;
    if (target.kind === 'resource') {
      delTitle.textContent = 'Delete this resource?';
      delMessage.textContent =
        target.item.type === 'file'
          ? `Are you sure you want to delete "${target.item.title}" and remove its uploaded file from storage?`
          : `Are you sure you want to delete "${target.item.title}" from the Teacher Portal?`;
      delConfirmBtn.textContent = 'Delete Resource';
    } else if (target.kind === 'category') {
      delTitle.textContent = 'Delete this category?';
      delMessage.textContent = `Are you sure you want to delete the category "${target.item.name}" and any empty subcategories inside it?`;
      delConfirmBtn.textContent = 'Delete Category';
    } else {
      delTitle.textContent = 'Remove this subcategory?';
      delMessage.textContent = `Are you sure you want to remove "${target.item.name}"? Any resources in it will stay safely under "${target.parentName}".`;
      delConfirmBtn.textContent = 'Remove Subcategory';
    }
    delDialog.showModal();
  }

  async function togglePin(resource: Resource): Promise<void> {
    const token = callbacks.getToken();
    if (!token) return;
    try {
      await updateResource(token, resource.id, { isPinned: !resource.isPinned });
      await callbacks.reloadPortal();
      callbacks.showBanner(
        resource.isPinned
          ? `Unpinned "${resource.title}".`
          : `Pinned "${resource.title}" to Most Accessed.`,
        'success'
      );
    } catch (err) {
      callbacks.showBanner(err instanceof Error ? err.message : 'Could not update resource.', 'error');
    }
  }

  async function saveCategoryOrder(nextIds: string[], focusKey?: string): Promise<void> {
    const token = callbacks.getToken();
    if (!token || isReordering) return;
    isReordering = true;
    try {
      await reorderCategories(token, nextIds);
      await callbacks.reloadPortal();
      callbacks.showBanner('Category order updated.', 'success');
      if (focusKey) {
        const btn = document.querySelector<HTMLButtonElement>(`[data-portal-sort="${CSS.escape(focusKey)}"]`);
        if (btn && !btn.disabled) btn.focus();
      }
    } catch (err) {
      callbacks.showBanner(err instanceof Error ? err.message : 'Could not reorder categories.', 'error');
    } finally {
      isReordering = false;
    }
  }

  async function saveSubcategoryOrder(
    categoryId: string,
    categoryName: string,
    nextIds: string[],
    focusKey?: string
  ): Promise<void> {
    const token = callbacks.getToken();
    if (!token || isReordering) return;
    isReordering = true;
    try {
      await reorderSubcategories(token, categoryId, nextIds);
      await callbacks.reloadPortal();
      callbacks.showBanner(`Subcategory order updated under "${categoryName}".`, 'success');
      if (focusKey) {
        const btn = document.querySelector<HTMLButtonElement>(`[data-portal-sort="${CSS.escape(focusKey)}"]`);
        if (btn && !btn.disabled) btn.focus();
      }
    } catch (err) {
      callbacks.showBanner(err instanceof Error ? err.message : 'Could not reorder subcategories.', 'error');
    } finally {
      isReordering = false;
    }
  }

  return {
    openAddResourceModal,
    openEditResourceModal,
    openTaxonomyModal,
    openDeleteModal,
    togglePin,
    saveCategoryOrder,
    saveSubcategoryOrder,
  };
}
