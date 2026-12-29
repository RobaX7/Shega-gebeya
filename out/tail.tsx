  const can = (action: string) => actions.includes(action as never);
  const disputed = deal.status === 'disputed';
  const value = Number(deal.amount);
  const transfer = transfers[deal.id];
  const chat = chats[deal.id] ?? null;
  const myAck = isPayee ? transfer?.risk_ack_seller : isPayer ? transfer?.risk_ack_buyer : true;

  // The one step, from one pure function: both sides read the same words.
  const stepSide: 'seller' | 'buyer' | 'other' = isPayee ? 'seller' : isPayer ? 'buyer' : 'other';
  const step = dealStep({
    deal, transfer: transfer ?? null, chat, side: stepSide, isCreator, amountLabel: birr(value),
  });

  const runStepAction = async () => {
    const kind = step.action?.kind;
    if (kind === 'pay' || kind === 'accept') {
      await call('accept_deal', { p_deal_id: deal.id }, 'accept');
      return;
    }
    if (kind === 'deliver') {
      await call('mark_deal_delivered', { p_deal: deal.id }, 'deliver');
      return;
    }
    if (kind === 'release') {
      if (transfer) {
        setBusy('release');
        const res = await releaseVerifiedTransfer(deal.id);
        setBusy(null);
        if (res?.error) { setError(res.error); push(res.error, 'error'); return; }
        push(res?.message ?? 'Funds released', 'success');
        await load();
        return;
      }
      await call('release_deal_escrow', { p_deal: deal.id }, 'release');
    }
  };

  const ackRisk = async () => {
    setBusy('ack');
    const { data } = await supabase.rpc('ack_transfer_risk', { p_deal: deal.id });
    setBusy(null);
    const res = data as { error?: string; success?: boolean } | null;
    if (res?.error) { push(res.error, 'error'); return; }
    await load();
  };

  const checkToken = async () => {
    if (!botTokenCheck.trim()) return;
    setBusy('token');
    const res = await runTransferCheck(deal.id, botTokenCheck.trim());
    setBusy(null);
    setBotTokenCheck('');
    if (res?.error) { setError(res.error); return; }
    await load();
  };

  const telegramStep = step.action?.kind === 'telegram';

  const extra = (
    <>
      {telegramStep && transfer && (
        <TelegramVerify
          role={isPayee ? 'seller' : 'buyer'}
          dealId={deal.id}
          assetType={transfer.asset_type}
          assetRef={transfer.asset_ref}
          onVerified={async () => { await load(); }}
          hint={isPayee
            ? 'The bot sends one code. It checks that you are the creator.'
            : 'The bot adds you to the channel and locks your account.'}
        />
      )}

      {transfer?.method === 'telegram_bot' && !transfer.ownership_verified_at && (
        <div className="rounded-2xl bg-surface2/60 p-2.5">
          <input
            value={botTokenCheck}
            onChange={(e) => setBotTokenCheck(e.target.value.trim())}
            placeholder="Bot token from BotFather"
            autoComplete="off"
            className="w-full h-10 px-3 rounded-xl bg-surface text-fg text-[12px] ring-1 ring-hairline/[0.08] outline-none"
          />
          <button
            type="button"
            onClick={() => void checkToken()}
            disabled={busy === 'token' || botTokenCheck.length < 20}
            className="mt-2 w-full h-10 rounded-xl bg-surface text-fg text-[12px] font-bold ring-1 ring-hairline/[0.08] disabled:opacity-50"
          >
            {busy === 'token' ? <Loader2 size={14} className="animate-spin mx-auto" /> : 'Check the bot'}
          </button>
        </div>
      )}

      {transfer?.risk === 'high' && !myAck && (
        <div className="rounded-2xl bg-danger/[var(--status-tint)] p-2.5">
          <p className="text-[11.5px] font-bold text-danger">High risk. This platform can ban the account.</p>
          <button
            type="button"
            onClick={() => void ackRisk()}
            disabled={busy === 'ack'}
            className="mt-2 h-9 px-3 rounded-xl bg-danger-solid text-onink text-[11.5px] font-bold"
          >
            I understand
          </button>
        </div>
      )}

      {disputeOpen && (
        <div className="space-y-2">
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            placeholder="What went wrong?"
            className="w-full p-3 rounded-2xl bg-surface2 ring-1 ring-hairline/[0.05] outline-none text-[13px] resize-none"
          />
          <div className="flex gap-2">
            <button
              onClick={async () => {
                const ok = await call('dispute_deal', { p_deal: deal.id, p_reason: reason.trim() }, 'dispute');
                if (ok) { setDisputeOpen(false); setReason(''); }
              }}
              disabled={busy === 'dispute'}
              className="flex-1 h-10 rounded-xl bg-danger-solid text-onink text-[12.5px] font-bold"
            >
              Open dispute
            </button>
            <button
              onClick={() => { setDisputeOpen(false); setReason(''); }}
              className="h-10 px-3 rounded-xl bg-surface2 text-muted text-[12.5px] font-bold"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 p-2.5 rounded-2xl bg-danger/[var(--status-tint)] ring-1 ring-danger/[var(--status-ring)] text-danger">
          <CircleAlert size={14} className="shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <p className="text-[11.5px] font-semibold leading-relaxed break-words">{error}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-3">
              {/balance|insufficient|top up|enough balance/i.test(error) && (
                <button
                  onClick={() => nav('/wallet')}
                  className="text-[11.5px] font-bold underline underline-offset-2"
                >
                  Add funds
                </button>
              )}
              <button
                onClick={() => { setError(null); lastErrorRef.current = null; void load(); }}
                className="text-[11.5px] font-bold underline underline-offset-2"
              >
                Retry
              </button>
            </div>
          </div>
          <button onClick={() => setError(null)} aria-label="Dismiss" className="shrink-0 p-0.5">
            <X size={13} />
          </button>
        </div>
      )}
    </>
  );

  const small = 'text-[12px] font-bold';
  const secondaryItems = [
    can('topup') ? (
      <button key="topup" onClick={() => nav('/wallet')} className={`${small} text-accent`}>Top up wallet</button>
    ) : null,
    can('counter') ? (
      <button key="counter" onClick={() => startCounter(deal)} disabled={!!busy} className={`${small} text-muted`}>
        Counter
      </button>
    ) : null,
    can('counter') ? (
      <button key="decline" onClick={() => call('decline_deal', { p_deal: deal.id }, 'decline')} disabled={!!busy} className={`${small} text-muted`}>
        Decline
      </button>
    ) : null,
    can('waiting') ? (
      <button key="cancel" onClick={() => call('decline_deal', { p_deal: deal.id }, 'decline')} disabled={!!busy} className={`${small} text-muted`}>
        Cancel offer
      </button>
    ) : null,
    isPayer && ['paid', 'delivered'].includes(deal.status) && !disputed ? (
      <button key="dispute" onClick={() => setDisputeOpen((v) => !v)} className={`${small} text-danger`}>
        Dispute
      </button>
    ) : null,
  ].filter(Boolean);
  const secondary = secondaryItems.length > 0 ? (
    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">{secondaryItems}</div>
  ) : null;

  // Everything technical stays here, folded away, and never repeats the step.
  const facts: Array<[string, string]> = [
    ['Deal ID', deal.id],
    ['Channel', transfer?.asset_chat_title || transfer?.asset_ref || deal.title || '—'],
    ['Price', birr(value)],
    ['Buyer', deal.buyer_id === me
      ? `You${transfer?.buyer_tg_username ? ` @${transfer.buyer_tg_username}` : ''}`
      : deal.buyer_id.slice(0, 8)],
    ['Seller', deal.seller_id === me ? 'You' : deal.seller_id.slice(0, 8)],
  ];
  if (transfer?.buyer_telegram_id) facts.push(['Buyer Telegram ID', String(transfer.buyer_telegram_id)]);
  if (transfer?.seller_telegram_id) facts.push(['Seller Telegram ID', String(transfer.seller_telegram_id)]);
  if (transfer?.asset_chat_id) facts.push(['Channel ID', String(transfer.asset_chat_id)]);
  facts.push(['Status', LABEL[deal.status] ?? deal.status]);
  facts.push(['Offer sent', new Date(deal.created_at).toLocaleString()]);
  if (transfer?.ownership_verified_at) facts.push(['Ownership verified', new Date(transfer.ownership_verified_at).toLocaleString()]);
  if (transfer?.transfer_verified_at) facts.push(['Transfer checked', new Date(transfer.transfer_verified_at).toLocaleString()]);
  if (transfer?.review_started_at) facts.push(['Review started', new Date(transfer.review_started_at).toLocaleString()]);

  const loadAudit = async () => {
    setLogBusy(true);
    const { data } = await supabase
      .from('transfer_audit')
      .select('id,action,detail,created_at')
      .eq('deal_id', deal.id)
      .order('created_at', { ascending: false })
      .limit(20);
    setLogBusy(false);
    setLog((data as AuditRow[]) ?? []);
  };

  const details = (
    <div className="space-y-1">
      {facts.map(([label, text]) => (
        <p key={label} className="text-[10.5px] leading-relaxed text-muted break-words">
          {label} <span className="font-semibold text-fg">{text}</span>
        </p>
      ))}
      <p className="pt-1.5 text-[10.5px] font-bold text-fg">Rules</p>
      <ul className="space-y-0.5 text-[10.5px] leading-relaxed text-muted">
        <li>· The MelaSeek bot stays in the channel until the money is released.</li>
        <li>· MelaSeek checks the new owner by itself.</li>
        <li>· A dispute freezes the money for support review.</li>
      </ul>
      {transfer && (
        <div className="pt-2">
          <button
            type="button"
            onClick={() => void loadAudit()}
            disabled={logBusy}
            className="text-[11px] font-bold text-accent flex items-center gap-1"
          >
            <History size={11} /> {log ? 'Refresh log' : 'Show audit log'}
          </button>
          {log && (
            <div className="mt-1.5 space-y-1">
              {log.length === 0 && <p className="text-[10.5px] text-faint">No entries yet.</p>}
              {log.map((row) => (
                <div key={row.id} className="flex items-start gap-1.5 text-[10px]">
                  <Check size={9} className="text-accent shrink-0 mt-1" />
                  <div className="min-w-0">
                    <p className="font-semibold text-fg break-words">
                      {row.action.replace('status:', 'Now: ').replace(/_/g, ' ')}
                    </p>
                    {row.detail?.reason && <p className="text-muted break-words">{row.detail.reason}</p>}
                    {row.detail?.note && <p className="text-muted break-words">{row.detail.note}</p>}
                    <p className="text-faint">{new Date(row.created_at).toLocaleString()}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <>
      {draftBar}
      <DealCard
        title={deal.title || 'Custom deal'}
        amount={birr(value)}
        statusLabel={LABEL[deal.status] ?? deal.status}
        step={step}
        busy={!!busy}
        onAction={() => { void runStepAction(); }}
        extra={extra}
        secondary={secondary}
        details={details}
      />
    </>
  );
}
