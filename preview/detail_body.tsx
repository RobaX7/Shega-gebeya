        {/* The short ID is what a person reads to support. Copy keeps the full
            id, so support finds the exact row. */}
        <div className="mt-3 flex items-center justify-between gap-2 rounded-2xl bg-surface2/60 px-3 py-2">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Deal ID</p>
            <p className="mt-0.5 font-mono text-[13px] font-extrabold text-fg">
              {dealCode(detailDeal.id) || 'Not available'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void copyText(detailDeal.id)}
            className="shrink-0 h-9 px-3 rounded-xl bg-surface text-fg text-[11.5px] font-bold ring-1 ring-hairline/[0.08] flex items-center gap-1.5 active:scale-95"
          >
            <Copy size={12} /> Copy
          </button>
        </div>

        <div className="mt-2 space-y-2 text-[12.5px]">
          <div className="rounded-2xl bg-surface2/50 ring-1 ring-hairline/[0.06] p-3">
            <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Channel</p>
            <p className="mt-1 font-semibold text-fg break-words">
              {detailChat?.title || detailTransfer?.asset_chat_title || detailTransfer?.asset_ref || detailDeal.title || 'Not available'}
            </p>
            {detailChat?.link ? (
              <a href={detailChat.link} target="_blank" rel="noreferrer" className="mt-0.5 block text-[11.5px] font-semibold text-accent break-all">
                {detailChat.link}
              </a>
            ) : detailTransfer?.asset_ref ? (
              <a
                href={`https://t.me/${String(detailTransfer.asset_ref).replace(/^@/, '')}`}
                target="_blank"
                rel="noreferrer"
                className="mt-0.5 block text-[11.5px] font-semibold text-accent break-all"
              >
                {`https://t.me/${String(detailTransfer.asset_ref).replace(/^@/, '')}`}
              </a>
            ) : null}
            {detailTransfer?.asset_chat_id && (
              <p className="mt-0.5 text-[11px] text-muted">Channel ID {detailTransfer.asset_chat_id}</p>
            )}
          </div>

          <div className="rounded-2xl bg-surface2/50 ring-1 ring-hairline/[0.06] p-3">
            <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Payment</p>
            <p className="mt-1 flex items-baseline justify-between gap-3">
              <span className="text-muted">Amount</span>
              <span className="font-bold text-fg tabular-nums">{birr(Number(detailDeal.amount))}</span>
            </p>
            <p className="mt-0.5 flex items-baseline justify-between gap-3">
              <span className="text-muted">Method</span>
              <span className="font-semibold text-fg text-right">{methodLabel(detailTransfer?.method)}</span>
            </p>
            <p className="mt-0.5 flex items-baseline justify-between gap-3">
              <span className="text-muted">Status</span>
              <span className={`font-semibold text-right ${detailDeal.status === 'released' ? 'text-accent' : 'text-fg'}`}>
                {LABEL[detailDeal.status] ?? detailDeal.status ?? 'Not available'}
              </span>
            </p>
          </div>

          <div className="rounded-2xl bg-surface2/50 ring-1 ring-hairline/[0.06] p-3">
            <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Buyer and seller</p>
            <p className="mt-1 flex items-baseline justify-between gap-3">
              <span className="text-muted shrink-0">Buyer</span>
              <span className="font-semibold text-fg text-right break-words">
                {detailDeal.buyer_id === me
                  ? `You${detailTransfer?.buyer_tg_username ? ` @${detailTransfer.buyer_tg_username}` : ''}`
                  : (peerName || 'Buyer')}
              </span>
            </p>
            <p className="mt-0.5 flex items-baseline justify-between gap-3">
              <span className="text-muted shrink-0">Seller</span>
              <span className="font-semibold text-fg text-right break-words">
                {detailDeal.seller_id === me ? 'You' : (peerName || 'Seller')}
              </span>
            </p>
            {detailTransfer?.buyer_telegram_id && (
              <p className="mt-0.5 flex items-baseline justify-between gap-3">
                <span className="text-muted shrink-0">Buyer Telegram</span>
                <span className="font-semibold text-fg text-right tabular-nums">{detailTransfer.buyer_telegram_id}</span>
              </p>
            )}
            {detailTransfer?.seller_telegram_id && (
              <p className="mt-0.5 flex items-baseline justify-between gap-3">
                <span className="text-muted shrink-0">Seller Telegram</span>
                <span className="font-semibold text-fg text-right tabular-nums">{detailTransfer.seller_telegram_id}</span>
              </p>
            )}
          </div>

          <div className="rounded-2xl bg-surface2/50 ring-1 ring-hairline/[0.06] p-3">
            <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Timeline</p>
            <p className="mt-1 text-[11px] text-muted">
              Offer sent: <span className="font-semibold text-fg">{detailDeal.created_at ? new Date(detailDeal.created_at).toLocaleString() : 'Not available'}</span>
            </p>
            <p className="mt-0.5 text-[11px] text-muted">
              Ownership verified: <span className="font-semibold text-fg">{detailTransfer?.ownership_verified_at ? new Date(detailTransfer.ownership_verified_at).toLocaleString() : 'Not available'}</span>
            </p>
            <p className="mt-0.5 text-[11px] text-muted">
              Transfer checked: <span className="font-semibold text-fg">{detailTransfer?.transfer_verified_at ? new Date(detailTransfer.transfer_verified_at).toLocaleString() : 'Not available'}</span>
            </p>
            <p className="mt-0.5 text-[11px] text-muted">
              Review started: <span className="font-semibold text-fg">{detailTransfer?.review_started_at ? new Date(detailTransfer.review_started_at).toLocaleString() : 'Not available'}</span>
            </p>
            {detailTransfer?.bot_removed_at && (
              <p className="mt-0.5 text-[11px] text-muted">
                Bot removed: <span className="font-semibold text-fg">{new Date(detailTransfer.bot_removed_at).toLocaleString()}</span>
              </p>
            )}
            {detailBusy && (
              <p className="mt-1.5 text-[11px] text-muted flex items-center gap-1.5">
                <Loader2 size={11} className="animate-spin" /> Loading the log…
              </p>
            )}
            {!detailBusy && (detailAudit && detailAudit.length > 0) && (
              <div className="mt-1.5 space-y-1">
                {detailAudit.map((row) => (
                  <div key={row.id} className="rounded-xl bg-surface/70 p-2">
                    <p className="text-[10.5px] font-semibold text-fg break-words">
                      {row.action.replace('status:', 'Now: ').replace(/_/g, ' ')}
                    </p>
                    {row.detail?.reason && (
                      <p className="text-[10px] text-muted break-words">{row.detail.reason}</p>
                    )}
                    {row.detail?.note && (
                      <p className="text-[10px] text-muted break-words">{row.detail.note}</p>
                    )}
                    <p className="text-[9.5px] text-faint">{new Date(row.created_at).toLocaleString()}</p>
                  </div>
                ))}
              </div>
            )}
            {detailTransfer?.last_check?.reason && (
              <p className="mt-1 text-[10.5px] leading-relaxed text-muted break-words">
                Last check: {detailTransfer.last_check.reason}
              </p>
            )}
          </div>
        </div>
