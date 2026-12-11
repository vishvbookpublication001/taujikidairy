import { createClient } from '@supabase/supabase-js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = req.body || {};

    // Gateway payload se orderId, status aur amount nikalne ke common field names
    const orderId =
      body.order_id ||
      body.orderId ||
      body.mchOrderNo ||
      body.out_trade_no ||
      body?.data?.order_id ||
      body?.data?.orderId ||
      '';

    const rawStatus = String(
      body.status ||
      body.pay_status ||
      body.trade_status ||
      body?.data?.status ||
      ''
    ).toUpperCase();

    const amount = Number(
      body.amount ||
      body.pay_amount ||
      body.money ||
      body?.data?.amount ||
      0
    );

    const isSuccess = ['SUCCESS', 'PAID', 'COMPLETED', 'COMPLETE', '1', 'TRUE'].includes(rawStatus);

    if (!orderId) {
      return res.status(400).json({ error: 'Missing order_id in webhook payload' });
    }

    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;

    if (supabaseUrl && supabaseKey) {
      const supabase = createClient(supabaseUrl, supabaseKey);

      // Deposits table mein order check/update (agar table bana ho)
      const { data: dep } = await supabase
        .from('deposits')
        .select('*')
        .eq('order_id', orderId)
        .maybeSingle();

      const finalAmount = amount > 0 ? amount : Number(dep?.amount || 0);
      const customerId = dep?.customer_id || body.customer_id || body.customerId || '';

      if (dep) {
        await supabase
          .from('deposits')
          .update({ status: isSuccess ? 'SUCCESS' : rawStatus || 'FAILED' })
          .eq('order_id', orderId);
      }

      // Payment success hone par customer ka recharge_balance badhana (agar pehle credit na hua ho)
      if (isSuccess && finalAmount > 0 && customerId && dep?.status !== 'SUCCESS') {
        const { data: cust } = await supabase
          .from('customers')
          .select('*')
          .eq('customer_id', customerId)
          .maybeSingle();

        if (cust) {
          const newRechargeBal = Number(cust.recharge_balance || 0) + finalAmount;
          const existingLedger = Array.isArray(cust.ledger) ? cust.ledger : [];
          const newEntry = {
            id: orderId,
            title: `Wallet Recharge via Gateway (₹${finalAmount})`,
            category: 'recharge',
            amount: finalAmount,
            type: 'RECHARGE',
            date: new Date().toLocaleString('en-IN', {
              day: '2-digit',
              month: 'short',
              hour: '2-digit',
              minute: '2-digit'
            })
          };

          await supabase
            .from('customers')
            .update({
              recharge_balance: newRechargeBal,
              ledger: [newEntry, ...existingLedger]
            })
            .eq('customer_id', customerId);
        }
      }
    }

    // Gateway ko turant 200 OK bhejna zaroori hota hai taaki wo baar-baar retry na kare
    return res.status(200).json({ received: true, orderId, status: isSuccess ? 'SUCCESS' : rawStatus });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Webhook error' });
  }
}
