import "server-only";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

let client: S3Client | undefined;

function getStorageConfig() {
  const { S3_ENDPOINT, S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY } = process.env;
  if (!S3_ENDPOINT || !S3_REGION || !S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) {
    throw new Error("CloudHike Storage is not configured.");
  }
  if (!client) {
    client = new S3Client({
      endpoint: S3_ENDPOINT,
      region: S3_REGION,
      forcePathStyle: true,
      requestChecksumCalculation: "WHEN_REQUIRED",
      credentials: { accessKeyId: S3_ACCESS_KEY_ID, secretAccessKey: S3_SECRET_ACCESS_KEY },
    });
  }
  return { client, bucket: S3_BUCKET };
}

export async function createUploadUrl(key: string, contentType: string) {
  const { client: s3, bucket } = getStorageConfig();
  return getSignedUrl(s3, new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType }), { expiresIn: 60 });
}

export async function createDownloadUrl(key: string) {
  const { client: s3, bucket } = getStorageConfig();
  return getSignedUrl(s3, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: 300 });
}

export async function getStoredObjectInfo(key: string) {
  const { client: s3, bucket } = getStorageConfig();
  return s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
}

export async function deleteStoredObject(key: string) {
  const { client: s3, bucket } = getStorageConfig();
  await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
}
