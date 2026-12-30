import { COMPANY } from './company';

export interface Policy {
  title: string;
  intro: string;
  sections: { heading: string; text?: string; points?: string[] }[];
}

const we = COMPANY.name;

/*
 * Plain-language policies that match what the software does (trial, grace
 * period, PayHere renewals, backups). A lawyer should read them before launch,
 * and the company decides the refund rules.
 */
export const TERMS: Policy = {
  title: 'Terms of Service',
  intro: `These terms are the agreement between ${we} ("we") and the restaurant or business that uses DineFlow ("you").`,
  sections: [
    { heading: 'The service', text: 'DineFlow is restaurant software: tills for Windows, tablets and Android, kitchen screens, online ordering and a cloud back office. It is a subscription service. The features you get depend on your plan.' },
    { heading: 'Your account', points: ['Give correct details about your business, and keep them up to date.', 'Keep passwords and staff PINs private. What is done with your accounts counts as done by you.', 'You decide which staff may use DineFlow and what each of them may do.'] },
    { heading: 'Free trial', text: 'A trial needs no card. When it ends you choose a plan to go on. If you do not, the account stops and nothing is charged.' },
    { heading: 'Paying', points: ['The subscription is paid in advance for each month or year, in Sri Lankan rupees, by card through PayHere or by bank transfer.', 'If you pay by card, PayHere charges the same card for each new period until you cancel.', 'If an invoice is not paid by its due date there is a grace period. After it the account is suspended until the invoice is paid.', 'We tell you by email before a price changes. A new price starts with your next period.'] },
    { heading: 'Cancelling', text: 'You can cancel at any time by writing to us. The service goes on until the end of the period you have paid for. See the Refund Policy.' },
    { heading: 'Your data', text: 'What you put into DineFlow (menu, sales, staff, customers) belongs to you. We use it only to run the service for you. You can export your reports while the account is open, and ask us for your data for 30 days after it ends.' },
    { heading: 'Tax and law', text: 'DineFlow works out tax from the settings you enter and helps you keep records. You remain responsible for your tax registration, your tax settings, your invoices and what you file with the Inland Revenue Department. DineFlow is not approved or certified by the Inland Revenue Department.' },
    { heading: 'What you may not do', points: ['Use DineFlow for anything against the law.', 'Try to get into another business\'s data, or disturb the service.', 'Copy, resell or rent out the software without our written permission.', 'Send marketing messages to people who did not agree to get them.'] },
    { heading: 'Availability', text: 'We work to keep DineFlow running and make backups every day, but we cannot promise that it never stops. Tills are made to keep selling without the internet; card payments, online orders and some other features need it.' },
    { heading: 'Responsibility', text: 'As far as the law allows, our total responsibility to you for one year is limited to what you paid us for that year, and we are not responsible for lost profit. Nothing here takes away rights that the law gives you.' },
    { heading: 'Ending the service', text: 'We may suspend an account that breaks these terms, does not pay or puts others at risk. Except in urgent cases we tell you first and give you time to put it right.' },
    { heading: 'Law and changes', text: 'The law of Sri Lanka applies, and its courts decide any dispute. If we change these terms we put the new text here and tell account owners by email.' },
  ],
};

export const PRIVACY: Policy = {
  title: 'Privacy Policy',
  intro: `This policy says what personal information DineFlow keeps, why, and what you can ask for. It is written with Sri Lanka's Personal Data Protection Act, No. 9 of 2022 in mind.`,
  sections: [
    { heading: 'Who is responsible', text: `${we} is responsible for the information of people who sign up for DineFlow. For a restaurant's own customers and staff, the restaurant is responsible and we keep the information on its behalf. If you ate at or ordered from a restaurant, please ask that restaurant first.` },
    { heading: 'What is kept', points: ['Account owners and users: name, email address, password (only in a form that cannot be read back) and sign-in history.', 'The business: name, address, tax details, subscription and payments.', 'Restaurant staff: name, role, PIN (only in a form that cannot be read back), working times and what they did on the till.', 'Restaurant customers: name, phone number, address, orders, loyalty points and bookings, if they give them.', 'Technical records: IP address, browser and error records, for security and for finding faults.'] },
    { heading: 'Cards', text: 'We never see or keep full card numbers. Online card payments are handled by PayHere. For bank card machines the till keeps only the approval code and, if the cashier enters them, the last four digits.' },
    { heading: 'Why it is used', points: ['To run the service: orders, receipts, reports, bookings and deliveries.', 'To send messages about the account, such as invoices and password resets.', 'For security, support and meeting legal duties such as tax records.', 'Marketing messages from a restaurant only go to customers who agreed. Every email has an unsubscribe link.'] },
    { heading: 'Who else handles it', points: ['The companies that run our servers, file storage and email sending. They may be outside Sri Lanka.', 'PayHere, for card payments of subscriptions.', 'If a restaurant uses the "Ask DineFlow" assistant, the question and the business figures needed to answer it go to the AI provider.', 'Authorities, when the law requires it.', 'We do not sell personal information.'] },
    { heading: 'Cookies', text: 'DineFlow uses only the cookies and browser storage it needs to keep you signed in, keep a till working without the internet and stop misuse. There are no advertising cookies.' },
    { heading: 'How long it is kept', text: 'As long as the account is open, and after that only as long as tax and other laws require. Daily backups are deleted after 30 days.' },
    { heading: 'Safety', text: 'Connections are encrypted, each restaurant\'s data is kept apart, and staff see only what their role allows. If there is a leak that puts you at risk, we tell you and the authorities as the law requires.' },
    { heading: 'What you can ask for', text: 'You can ask to see your information, have it corrected or deleted, or stop it being used for marketing. Write to us using the details below.' },
  ],
};

export const REFUNDS: Policy = {
  title: 'Refund and Cancellation Policy',
  intro: `This policy is about DineFlow subscriptions paid to ${we}. For food you ordered from a restaurant, please contact that restaurant.`,
  sections: [
    { heading: 'Try it first', text: 'There is a free trial with no card needed, so you can check that DineFlow suits your restaurant before you pay.' },
    { heading: 'Cancelling', text: 'Write to us by email or phone at least 3 working days before your next payment date. We stop the renewal with PayHere and confirm it to you. You can use DineFlow until the end of the period you have paid for.' },
    { heading: 'When we give money back', points: ['You were charged twice, or charged the wrong amount: the extra is returned in full.', 'You were charged after you had cancelled in time: that payment is returned in full.', 'You could not use DineFlow because of a fault on our side that we did not put right: the part of the period you lost is returned.'] },
    { heading: 'When we do not', text: 'Otherwise, a month or year that has started is not refunded.' },
    { heading: 'How to ask', text: 'Write to us within 14 days of the payment with your restaurant\'s name and the invoice number. We answer within 3 working days. Approved refunds go back to the same card or bank account within 14 working days; your bank may need a few days more.' },
    { heading: 'Delivery of the service', text: 'DineFlow is delivered online. Nothing is shipped. The account is ready as soon as the payment is confirmed.' },
  ],
};
