import { NextFunction, Response } from 'express';
import archiver from 'archiver';
import axios from 'axios';
import { prisma } from '../lib/clients';
import { AuthenticatedRequest } from '../middlewares/auth';
import { HttpError, customerScope, documentScope, findCustomerForUser, requireCustomerPermission } from '../utils/access';
import { signedFileUrl, uploadBufferToS3 } from '../utils/s3';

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

    // Set headers for ZIP download
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename=customer_${customerId}_documents.zip`);

    const archive = archiver('zip', { zlib: { level: 9 } });

    // Catch archiver warnings and errors
    archive.on('warning', function (err) {
      if (err.code === 'ENOENT') {
        console.warn('Archiver warning:', err);
      } else {
        throw err;
      }
    });

    archive.on('error', function (err) {
      throw err;
    });

    // Pipe archive data to the response
    archive.pipe(res);

    // Fetch and append each document
    for (const doc of documents) {
      try {
        const url = await signedFileUrl(doc.url);
        if (!url) continue; // never stored
        const response = await axios({ method: 'GET', url, responseType: 'stream' });
        const ext = doc.url.split('.').pop() || 'pdf';
        archive.append(response.data, { name: `${doc.type}_${doc.id}.${ext}` });
      } catch (e) {
        console.error(`Failed to fetch doc ${doc.id}: `, e);
      }
    }

    archive.finalize();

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
