import { supabase } from './supabase';

export function getStorageObjectPath(bucket: string, value: string): string {
  if (!value) {
    throw new Error('A storage object path is required');
  }

  if (!/^https?:\/\//i.test(value)) {
    return value.replace(/^\/+/, '');
  }

  const url = new URL(value);
  const markers = [
    `/storage/v1/object/public/${bucket}/`,
    `/storage/v1/object/sign/${bucket}/`,
    `/storage/v1/object/authenticated/${bucket}/`,
    `/${bucket}/`,
  ];
  const marker = markers.find((candidate) => url.pathname.includes(candidate));

  if (!marker) {
    throw new Error(`The file URL does not belong to the ${bucket} bucket`);
  }

  return decodeURIComponent(url.pathname.split(marker)[1]).replace(/^\/+/, '');
}

export async function createPrivateObjectUrl(
  bucket: string,
  value: string,
  expiresInSeconds = 3600,
): Promise<string> {
  const path = getStorageObjectPath(bucket, value);
  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUrl(path, expiresInSeconds);

  if (error || !data?.signedUrl) {
    throw error ?? new Error('Unable to create a private file URL');
  }

  return data.signedUrl;
}
