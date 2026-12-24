import type { DocumentRecord } from "@/features/documents/document-api";
import type { ComparedQuote, Comparison, QuoteSummary, VendorQuote } from "@/features/quotes/quote-api";

type Item = VendorQuote["items"][number];

export function itemWith(changes: Partial<Item> = {}): Item {
  return {
    id: "i1", category: "catering", service: "food", description: "Dinner", amount: "145000.00",
    source: { page: 1, words: "Dinner 1,45,000.00", verified: true }, ...changes,
  };
}

export function quoteWith(changes: Partial<VendorQuote> = {}): VendorQuote {
  return {
    id: "q1", event_id: "e1", document_id: "d1", vendor_name: "Green Fork", status: "draft",
    selected: false, total: "145000.00", expires_on: null, created_at: "2026-12-01T00:00:00Z",
    categories: ["catering"], tax_included: "yes", tax_amount: null, deposit: null, currency: "INR",
    version: 1,
    terms: "", notes: "", items: [itemWith()], problems: [], difference: "0.00",
    sources: { total: { page: 1, words: "Total 1,45,000.00", verified: true } }, ...changes,
  };
}

export function summaryWith(changes: Partial<QuoteSummary> = {}): QuoteSummary {
  return {
    id: "q1", event_id: "e1", document_id: null, vendor_name: "Green Fork", status: "confirmed",
    selected: false, total: "145000.00", expires_on: null, created_at: "2026-12-01T00:00:00Z",
    categories: ["catering"], ...changes,
  };
}

export function documentWith(changes: Partial<DocumentRecord> = {}): DocumentRecord {
  return {
    id: "d1", event_id: "e1", kind: "quote", filename: "fork.pdf", content_type: "application/pdf",
    size: 10, status: "ready", failure: null, page_count: 1, created_at: "2026-12-01T00:00:00Z",
    quote_id: null, unread_pages: [], ...changes,
  };
}

export function comparedWith(changes: Partial<ComparedQuote> = {}): ComparedQuote {
  return {
    id: "q1", vendor_name: "Green Fork", selected: false, total: "145000.00",
    category_amount: "145000.00", per_guest: "805.56", past_difference: "-5000.00",
    tax_included: "yes", tax_amount: null, deposit: null, deposit_percent: null, expires_on: null,
    days_left: null, terms: "", services: { food: "145000.00" }, currency: "INR", ...changes,
  };
}

export function comparisonWith(changes: Partial<Comparison> = {}): Comparison {
  return {
    category: "catering", guest_count: 180, services: ["food"], past_amount: "150000.00",
    past_per_guest: "833.33", past_count: 4, quotes: [comparedWith()], paid_twice: [], may_overlap: [], drafts: 0,
    ...changes,
  };
}

export const page = (items: unknown[]) => ({ items, next_cursor: null });
export const PAGES = [{ number: 1, text: "Green Fork\nDinner 1,45,000.00\nTotal 1,45,000.00" }];
