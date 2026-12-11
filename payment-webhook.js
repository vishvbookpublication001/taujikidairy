import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.SUPABASE_URL || 'https://vrfrwwfetchuecgbmazm.supabase.co',
  process.env.SUPABASE_SERVICE_ROLE_KEY || ''
);

export default async function handler(req, res) {
  if (req.method !== 'POST' && req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const payload = req.method === 'POST' ? (req.body || {}) : (req.query || {});
    const data = payload.data || payload;

    const orderId = String(
      data.order_id || data.merchant_order_id || data.out_trade_no || payload.order_id || ''
    );
    const statusRaw = String(
      data.status || data.trade_status || payload.status || ''
    ).toLowerCase();

    if (!orderId) {
      return res.status(400).json({ error: 'Missing order_id' });
    }

    const isPaid = ['paid', 'success', 'succeeded', 'completed', '1'].includes(statusRaw);
    if (!isPaid) {
      return res.status(200).json({ received: true, status: statusRaw || 'ignored' });
    }

    const { data: deposit, error: depErr } = await supabase
      .from('deposits')
      .select('*')
      .eq('order_id', orderId)
      .single();

    if (depErr || !deposit) {
      return res.status(404).json({ error: 'Deposit order not found' });
    }

    if (deposit.status === 'Paid') {
      return res.status(200).json({ received: true, alreadyProcessed: true });
    }

    await supabase
      .from('deposits')
      .update({
        status: 'Paid',
        gateway_order_id: String(data.id || data.transaction_id || deposit.gateway_order_id || ''),
        paid_at: new Date().toISOString()
      })
      .eq('order_id', orderId);

    const { data: customer } = await supabase
      .from('customers')
      .select('*')
      .eq('customer_id', deposit.customer_id)
      .single();

    if (customer) {
      const addAmount = Number(deposit.amount || 0);
      const newRechargeBal = Number(customer.recharge_balance || 0) + addAmount;
      const unlockVip = addAmount >= 800 && Boolean(customer.pending_vip_unlock);

      const newLedgerEntry = {
        id: orderId,
        title: unlockVip
          ? `Wallet Deposit #${orderId} (₹800 VIP Withdrawal Unlocked)`
          : `Wallet Deposit #${orderId}`,
        category: 'recharge',
        amount: addAmount,
        type: 'RECHARGE',
        date: new Date().toLocaleString('en-IN', {
          day: '2-digit',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit'
        })
      };

      const updatedLedger = [newLedgerEntry, ...(Array.isArray(customer.ledger) ? customer.ledger : [])];

      await supabase
        .from('customers')
        .update({
          recharge_balance: newRechargeBal,
          vip_level: unlockVip ? Math.max(Number(customer.vip_level || 0), 1) : customer.vip_level,
          has_vip_pass: unlockVip ? true : customer.has_vip_pass,
          pending_vip_unlock: unlockVip ? false : customer.pending_vip_unlock,
          ledger: updatedLedger
        })
        .eq('customer_id', customer.customer_id);
    }

    return res.status(200).json({ success: true, orderId });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Webhook processing error' });
  }
}