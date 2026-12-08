import type { DomainPackKey } from './types';

export interface SampleRequest {
  id: string;
  label: string;
  tag: string;
  domain: DomainPackKey;
  text: string;
}

export const SAMPLE_REQUESTS: SampleRequest[] = [
  {
    id: 'vague-modern',
    label: 'Vague 5-Word Prompt',
    tag: 'High Risk',
    domain: 'website',
    text: 'Build a modern website quickly',
  },
  {
    id: 'clinic-mixed',
    label: 'Dental Clinic Email',
    tag: 'Negations + Mixed',
    domain: 'website',
    text: 'Hi! We need a 5-page marketing website for our dental clinic by April 18, 2026. Pages needed: Home, Services, Our Dentists, Pricing, and Contact. Patients should be able to book appointments via Calendly and submit an insurance inquiry form. Do NOT use WordPress and no blog. We already have our logo and brand colors, and our office manager will write all copy by March 25. Keep the design clean and user-friendly. Built in Webflow or React, under $4,500, mobile responsive. Hosting and maintenance details TBD.',
  },
  {
    id: 'ops-dashboard',
    label: 'Internal Ops Dashboard',
    tag: 'Clash + Gaps',
    domain: 'internal_tool',
    text: 'Create a simple internal dashboard for our ops team to track weekly shipments and export CSV reports. Login with Google SSO and role-based access. Needs to be ready ASAP. Budget is tight.',
  },
  {
    id: 'email-thread-bakery',
    label: 'Raw Email w/ Signature',
    tag: 'Thread Hygiene',
    domain: 'ecommerce',
    text: `From: Priya Sharma <priya@warmcrustbakery.in>
Subject: Website for our bakery

Hey! Need a site for my bakery in 10 days with WhatsApp order button, around 25k INR. Photos are on my Google Drive. No user login needed.

Best regards,
Priya Sharma
WarmCrust Bakery | +91-9876543210

On Mon, Nov 30, Agency wrote:
> We build enterprise Shopify and Magento stores with multi-currency ERP sync!`,
  },
];
