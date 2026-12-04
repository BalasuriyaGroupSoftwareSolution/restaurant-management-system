export interface EmailMessage {
  recipients: string[];
  subject: string;
  html: string;
  text?: string;
}
