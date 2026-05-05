export interface EditableRef {
  collection: string;
  id: string;
  field: string;
}

export function editableId(ref: EditableRef): string {
  return `${ref.collection}:${ref.id}:${ref.field}`;
}

export function parseEditableId(value: string): EditableRef | null {
  const parts = value.split(':');
  if (parts.length !== 3) return null;
  const [collection, id, field] = parts;
  if (!collection || !id || !field) return null;
  return { collection, id, field };
}

export const EDITABLE_ATTR = 'data-ccms-id';
