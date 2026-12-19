import { NextFunction, Response } from 'express';
import archiver from 'archiver';
import axios from 'axios';
import { prisma } from '../lib/clients';
import { AuthenticatedRequest } from '../middlewares/auth';
import { HttpError, customerScope, documentScope, findCustomerForUser, requireCustomerPermission } from '../utils/access';
import { signedFileUrl, uploadBufferToS3 } from '../utils/s3';
import { remakeAgreement } from '../services/deal.service';

export const downloadAllDocuments = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { customerId } = req.params;
    requireCustomerPermission(req.user!, 'documents');
    await findCustomerForUser(req.user!, customerId);

    const documents = await prisma.document.findMany({
      where: { customerId, ...documentScope(req.user!) }
    });

    if (!documents || documents.length === 0) {
      return res.status(404).json({ success: false, error: 'No documents found for this customer' });
    }

    // Every file is fetched first, so that the answer can say which ones could not be
    const fetched: { name: string; data: Buffer }[] = [];
    const failed: string[] = [];
    for (const doc of documents) {
      const label = `${doc.type.replace(/_/g, ' ').toLowerCase()} (uploaded ${doc.createdAt.toISOString().slice(0, 10)})`;
      try {
        const url = await signedFileUrl(doc.url);
        if (!url) { failed.push(`${label}: never stored`); continue; }
        const response = await axios.get(url, { responseType: 'arraybuffer', timeout: 30000 });
        const ext = (doc.url.split('?')[0].split('.').pop() || 'pdf').slice(0, 5);
        fetched.push({ name: `${doc.type}_${doc.id}.${ext}`, data: Buffer.from(response.data) });
      } catch (e: any) {
        console.error(`Failed to fetch doc ${doc.id}: ${e?.message}`);
        failed.push(`${label}: could not be fetched from storage`);
      }
    }
    if (!fetched.length) {
      throw new HttpError(502, 'FILES_UNAVAILABLE', 'None of the files could be fetched from storage. Try again later');
    }

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename=customer_${customerId}_documents.zip`);
    // The screen reads this to warn that the ZIP is incomplete
    res.setHeader('X-Missing-Files', String(failed.length));

    const archive = archiver('zip', { zlib: { level: 9 } });
    archive.on('warning', (err) => console.warn('Archiver warning:', err));
    archive.on('error', (err) => {
      console.error('Archiver error:', err);
      res.destroy(err);
    });
    archive.pipe(res);
    for (const file of fetched) archive.append(file.data, { name: file.name });
    if (failed.length) {
      archive.append(`These files are missing from this ZIP:\n\n${failed.join('\n')}\n`, { name: 'MISSING_FILES.txt' });
    }
    await archive.finalize();

  } catch (err) { next(err); }
};

/** Removes a wrongly uploaded document. Invoices stay: they are the customer's bill. */
export const deleteDocument = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    requireCustomerPermission(req.user!, 'documents');
    if (!['ADMIN', 'PROJECT_HEAD', 'DOCUMENTATION', 'DEALER_ADMIN'].includes(req.user!.role)) {
      throw new HttpError(403, 'FORBIDDEN', 'Only the documentation team or an admin can delete documents');
    }
    const document = await prisma.document.findFirst({
      where: { id: req.params.id, customer: customerScope(req.user!), ...documentScope(req.user!) },
    });
    if (!document) throw new HttpError(404, 'NOT_FOUND', 'Document not found');
    if (document.type === 'INVOICE') {
      throw new HttpError(409, 'INVOICE_DOCUMENT', 'An invoice cannot be deleted here');
    }

    await prisma.$transaction([
      prisma.document.delete({ where: { id: document.id } }),
      prisma.timelineEvent.create({
        data: {
          customerId: document.customerId,
          eventType: 'DOCUMENT_DELETED',
          description: `${document.type.replace(/_/g, ' ').toLowerCase()} deleted`,
          performedBy: req.user!.id,
        },
      }),
    ]);
    res.json({ success: true });
  } catch (err) { next(err); }
};

export const remakeAgreementDocument = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const document = await remakeAgreement(req.user!, req.params.customerId);
    res.status(201).json({ success: true, data: document });
  } catch (err) { next(err); }
};

export const downloadDocument = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    requireCustomerPermission(req.user!, 'documents');
    const document = await prisma.document.findFirst({
      where: { id: req.params.id, customer: customerScope(req.user!), ...documentScope(req.user!) },
    });
    if (!document) throw new HttpError(404, 'NOT_FOUND', 'Document not found');

    const url = await signedFileUrl(document.url);
    if (!url) throw new HttpError(404, 'FILE_MISSING', 'This file was never stored. Please upload it again.');
    res.json({ success: true, url });
  } catch (err) { next(err); }
};

export const uploadDocuments = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { customerId } = req.body; // checked by validateDocumentUpload
    requireCustomerPermission(req.user!, 'documents');
    const customer = await findCustomerForUser(req.user!, customerId);

    const files = (req.files as Express.Multer.File[]) || [];
    if (!files.length) {
      throw new HttpError(400, 'NO_FILES', 'Please choose a file');
    }

    const uploadedBy = req.user!.id;
    const docType = req.body.type || 'OTHER';
    const timestamp = Date.now();

    const created = await Promise.all(
      files.map(async (file, idx) => {
        // Security: Sanitize filename to prevent path traversal
        const sanitizedFilename = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
        const key = `documents/${customerId}/${docType}/${timestamp}_${idx}_${sanitizedFilename}`;
        const url = await uploadBufferToS3(file.buffer, key, file.mimetype);
        return prisma.document.create({
          data: {
            customerId,
            leadId: customer.leadId,
            type: docType,
            url,
            uploadedBy,
          },
        });
      })
    );

    await prisma.timelineEvent.create({
      data: {
        customerId,
        eventType: 'DOCUMENT_UPLOADED',
        description: `${docType.replace(/_/g, ' ').toLowerCase()} uploaded (${created.length} ${created.length === 1 ? 'file' : 'files'})`,
        performedBy: uploadedBy,
      },
    });

    res.status(201).json({ success: true, data: created });
  } catch (err) { next(err); }
};
