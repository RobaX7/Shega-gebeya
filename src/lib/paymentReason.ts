/**
 * Turn a raw verification reason code (from gateway-verify / wallet-deposit-verify
 * / the Telebirr / CBE upstreams) into a sentence a buyer can act on. Mirrors
 * the mapping used on the order checkout page so wallet top ups read the same.
 */
export function prettyReason(reason?: string): string | null {
  if (!reason) return null;
  const r = reason.toLowerCase();

  // Exact matches first
  const exact: Record<string, string> = {
    'order_not_found': 'We could not find this order.',
    'not_your_order': 'This order does not belong to your account.',
    'order_expired': 'This payment window has closed. Please start a new order.',
    'no_amount_in_receipt': 'We could not read the amount on this receipt.',
    'no_receiver_in_receipt': 'We could not read the receiver on this receipt.',
    'no_transaction_id': 'We could not read the reference number on this receipt.',
    'duplicate_transaction': 'This reference was already used on a previous order.',
    'invalid_reference_format': 'That reference format looks wrong. Please check and try again.',
    'reference not found': 'We could not find this transaction. Please check the reference and try again.',
    'receipt host unreachable': 'Telebirr is not reachable right now. Please try again in a moment.',
    'receipt host timeout': 'Telebirr is slow to respond. Please try again in a moment.',
    'receipt host mismatch': 'Receipt check failed. Please try again.',
    'missing_params': 'Something is missing. Please try again.',
    'bad_signature': 'Secure check failed. Please try again.',
    'bad_json': 'Something went wrong. Please try again.',
    'bad_amount': 'Invalid amount. Please try again.',
    'bad_method': 'Invalid payment method. Please try again.',
    'missing_external_ref': 'Order reference missing. Please try again.',
    'unparseable_paid_at': 'We could not read the payment date on this receipt.',
    'CBE receipt not found': 'We could not find this CBE receipt. Please check the link and try again.',
    'invalid CBE receipt reference': 'That CBE link looks wrong. Please paste the full link from your SMS.',
    'CBE auth required — headers may have changed': 'CBE verification is temporarily unavailable. Please try again later.',
    'CBE read timeout': 'CBE is slow to respond. Please try again in a moment.',
    'CBE server error 500': 'CBE is temporarily unavailable. Please try again later.',
    'no gateway order — call gateway-create first': 'Payment session lost. Please tap Change and start over.',
    'Failed to send a request to the Edge Function': 'Connection failed. Please check your internet and try again.',
    'Edge Function returned a non-2xx status code': 'Connection failed. Please check your internet and try again.',
  };
  if (exact[reason]) return exact[reason];
  if (exact[r]) return exact[r];

  // Pattern matches
  if (r.startsWith('invalid_reference'))
    return 'That transaction number is not valid. Please check it and try again.';
  if (r.startsWith('amount_mismatch'))
    return 'The amount you sent does not match. Please send the exact amount shown above.';
  if (r.startsWith('receiver_mismatch') || r.startsWith('receiver_tail_mismatch') ||
      r.startsWith('receiver_name_mismatch') || r.startsWith('receiver_phone_suffix_mismatch'))
    return 'This payment was sent to a different account. Please send it to the number shown above.';
  if (r.startsWith('paid_before_order'))
    return 'This payment was made before this request was created. Please try a new one.';
  if (r.startsWith('paid_after_expiry'))
    return 'This payment came after the request expired. Please start a new one.';
  if (r.startsWith('order_status='))
    return 'This request can no longer be paid. Please start a new one.';
  if (r.startsWith('receipt_status='))
    return 'This transaction was not completed successfully.';
  if (r.startsWith('receipt host returned') || r.startsWith('telebirr server error'))
    return 'Telebirr is taking too long to answer. Please tap Verify again in a moment.';
  if (r.startsWith('rate-limited') || r.startsWith('rate_limited'))
    return 'Too many attempts. Please wait a minute and try again.';
  if (r.startsWith('invalid_expected_amount'))
    return 'Invalid amount. Please try again.';
  if (r.startsWith('receipt_status_not_settled'))
    return 'This transaction was not completed successfully.';
  if (r.startsWith('receipt_host_timeout') || r.startsWith('receipt_host_unreachable') ||
      r.startsWith('receipt_host_error'))
    return 'Telebirr is taking too long to answer. Please tap Verify again in a moment.';
  if (r.startsWith('reference_not_found'))
    return 'We could not find this transaction yet. If you have just paid, wait a few seconds and tap Verify again.';
  if (r.startsWith('upstream_rate_limited'))
    return 'Telebirr is checking too many receipts right now. Please wait a minute and tap Verify again.';
  if (r.startsWith('duplicate_transaction') || r.startsWith('already_linked_to'))
    return 'This reference was already used on a previous payment.';
  if (r.startsWith('internal'))
    return 'Something went wrong on our side. Please try again.';

  // Fallback — show the raw reason so nothing is silently hidden
  return reason;
}
