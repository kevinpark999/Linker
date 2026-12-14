import { createHmac, timingSafeEqual } from 'node:crypto';
import { checkOpenAIResponse } from './services.mjs';
import { classifyUploadedPDF, classifyUploadedPDFHeader, materialFocus, materialSection, pdfPartBytes, readUploadedPDF } from './materials.mjs';

const partSize = 2000000;
const maxSize = 10000000;
const uploadIdPattern = /^upload_[\w-]{1,128}$/;
const partIdPattern = /^part_[\w-]{1,128}$/;
const fileIdPattern = /^file[-_][\w-]{1,128}$/;
const bad = {status: 400, body: {error: 'PDF 업로드가 올바르지 않아요. 10MB 이하의 PDF를 다시 선택해 주세요.'}};
const ok = body => ({status: 200, body});

function sign(payload, userId) {
  return createHmac('sha256', process.env.BETTER_AUTH_SECRET)
    .update(JSON.stringify(['pdf-upload', userId, payload])).digest();
}

function readTicket(ticket, userId) {
  if (typeof ticket !== 'string' || !/^[\w-]{1,512}\.[\w-]{43}$/.test(ticket)) return null;
  const [payload, digest] = ticket.split('.');
  if (!timingSafeEqual(sign(payload, userId), Buffer.from(digest, 'base64url'))) return null;
  const upload = JSON.parse(Buffer.from(payload, 'base64url').toString());
  return upload.expires > Date.now() ? upload : null;
}

function issueTicket(data, userId) {
  const payload = Buffer.from(JSON.stringify({...data, expires: Date.now() + 15 * 60 * 1000})).toString('base64url');
  return payload + '.' + sign(payload, userId).toString('base64url');
}

export async function uploadPDF(body, userId, fetcher = fetch) {
  async function request(path, data, method = 'POST', timeout = 8000) {
    const form = data instanceof FormData;
    const response = await fetcher('https://api.openai.com/v1/' + path, {
      method, redirect: 'error', signal: AbortSignal.timeout(timeout),
      headers: {
        Authorization: 'Bearer ' + process.env.OPENAI_API_KEY,
        ...(form || !data ? {} : {'Content-Type': 'application/json'})
      },
      body: form ? data : data && JSON.stringify(data)
    });
    await checkOpenAIResponse(response);
    return response.json();
  }

  async function addPart(id, bytes) {
    const data = new FormData();
    data.append('data', new Blob([bytes]), 'part');
    const part = await request('uploads/' + id + '/parts', data);
    if (part.upload_id !== id || typeof part.id !== 'string' || !partIdPattern.test(part.id)) {
      throw new Error('Invalid PDF upload part');
    }
    return part.id;
  }
  const deleteFile = id => request('files/' + id, undefined, 'DELETE', 3000).catch(() => {});
  async function recognizeFile(id, classify, section, keep, focus, inspect = false) {
    try {
      return ok(await readUploadedPDF(id, fetcher, classify, section, inspect, focus));
    } finally {
      if (!keep) await deleteFile(id);
    }
  }

  if (body.action === 'start-pdf') {
    const {size, pdf} = body;
    if (!Number.isSafeInteger(size) || size <= partSize || size > maxSize) return bad;
    const bytes = pdfPartBytes(pdf);
    if (bytes?.length !== partSize || bytes.subarray(0, 5).toString('ascii') !== '%PDF-') return bad;
    const {id} = await request('uploads', {
      bytes: size, filename: 'problem.pdf', mime_type: 'application/pdf', purpose: 'assistants',
      expires_after: {anchor: 'created_at', seconds: 3600}
    });
    if (typeof id !== 'string' || !uploadIdPattern.test(id)) throw new Error('Invalid PDF upload ID');
    try {
      const partId = await addPart(id, bytes);
      return ok({ticket: issueTicket({id, partId, size}, userId), partId});
    } catch (error) {
      await request('uploads/' + id + '/cancel', undefined, 'POST', 3000).catch(() => {});
      throw error;
    }
  }

  const upload = readTicket(body.ticket, userId);
  if (!upload) return bad;
  if (body.action === 'release-pdf') {
    if (!upload.fileId) return bad;
    await deleteFile(upload.fileId);
    return ok({released: true});
  }
  if (body.action === 'classify-pdf') {
    if (!upload.fileId || !upload.shared) return bad;
    if (body.headerOnly === true) return ok(await classifyUploadedPDFHeader(upload.fileId, fetcher));
    return ok(await classifyUploadedPDF(upload.fileId, fetcher));
  }
  if (body.action === 'read-pdf') {
    if (!upload.fileId) return bad;
    const section = materialSection(body.section);
    if (!upload.shared && (upload.sectionCount ? !section || section.number > upload.sectionCount : section)) return bad;
    return recognizeFile(upload.fileId, body.classify === true, section, Boolean(upload.shared || upload.sectionCount), materialFocus(body.focus),
      body.inspect === true && !section);
  }
  if (!upload.id) return bad;
  const path = 'uploads/' + upload.id;
  if (body.action === 'cancel-pdf') {
    await request(path + '/cancel', undefined, 'POST', 3000).catch(() => {});
    return ok({cancelled: true});
  }
  if (body.action === 'pdf-part') {
    const bytes = pdfPartBytes(body.pdf);
    if (!bytes?.length || (bytes.length !== partSize && bytes.length !== upload.size % partSize)) return bad;
    return ok({partId: await addPart(upload.id, bytes)});
  }
  if (body.action !== 'finish-pdf') return bad;
  const {parts} = body;
  if (!Array.isArray(parts) || parts.length !== Math.ceil(upload.size / partSize) ||
      parts[0] !== upload.partId || new Set(parts).size !== parts.length ||
      !parts.every(part => typeof part === 'string' && partIdPattern.test(part))) return bad;
  const {file} = await request(path + '/complete', {part_ids: parts});
  const id = file?.id;
  if (typeof id !== 'string' || !fileIdPattern.test(id)) throw new Error('Invalid PDF file ID');
  if (body.prepareOnly === true) return ok({recognitionTicket: issueTicket({fileId: id, shared: true}, userId)});
  if (body.inspect === true) {
    let keep = false;
    try {
      const material = await readUploadedPDF(id, fetcher, false, undefined, true);
      if (material.text) return ok(material);
      const recognitionTicket = issueTicket({fileId: id, sectionCount: material.sections?.length}, userId);
      keep = true;
      return ok({...material, recognitionTicket});
    } finally {
      if (!keep) await deleteFile(id);
    }
  }
  if (body.classifyOnly !== true) return recognizeFile(id, body.classify === true, materialSection(body.section));
  try {
    const classification = await classifyUploadedPDF(id, fetcher);
    return ok({...classification, recognitionTicket: issueTicket({
      fileId: id, sectionCount: classification.sections?.length
    }, userId)});
  } catch (error) {
    await deleteFile(id);
    throw error;
  }
}
