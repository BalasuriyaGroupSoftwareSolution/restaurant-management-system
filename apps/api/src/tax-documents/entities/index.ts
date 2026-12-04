import { TaxDocumentEntity } from './tax-document.entity.js';
import { DocumentCounterEntity } from './document-counter.entity.js';
import { InvoiceRequestEntity } from './invoice-request.entity.js';
import { RamisTransmissionEntity } from './ramis-transmission.entity.js';
import { RamisExceptionEntity } from './ramis-exception.entity.js';

export { TaxDocumentEntity, DocumentCounterEntity, InvoiceRequestEntity, RamisTransmissionEntity, RamisExceptionEntity };

export const TAX_DOCUMENT_ENTITIES = [TaxDocumentEntity, DocumentCounterEntity, InvoiceRequestEntity, RamisTransmissionEntity, RamisExceptionEntity];
