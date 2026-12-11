import crypto from 'crypto';
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.SUPABASE_URL || 'https://vrfrwwfetchuecgbmazm.supabase.co',
  process.env.SUPABASE_SERVICE_ROLE_KEY || ''
);

function generateSign(params, secret) {
  const filtered = {};
  for (const [k, v] of Object.entries(params)) {
    if (k === 'sign' || v === undefined || v === null || v === '') continue;
    filtered[k] = typeof v === 'object' ? JSON.stringify(v) : String(v);
  }
  const sortedKeys = Object.keys(filtered).sort();
  const baseStr = sortedKeys.map((k) => `${k}=${filtered[k]}`).join('&') + secret;
  return crypto.createHash('md5').update(baseStr).digest('hex');
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { customerId, phone, amount, channelCode } = req.body || {};
    const numericAmount = Number(amount);

    if (!customerId || !Number.isFinite(numericAmount) || numericAmount < 100) {
      return res.status(400).json({ error: 'Valid customerId and amount (min ₹100) required' });
    }

    const merchantId = process.env.SUNPAY_MERCHANT_ID || '7690853';
    const secretKey = process.env.SUNPAY_SECRET_KEY || '';
    const payinUrl = process.env.SUNPAY_PAYIN_URL || 'https://ttpay.buzz/api/public/v1/payins';

    if (!secretKey) {
      return res.status(500).json({ error: 'SUNPAY_SECRET_KEY missing in environment variables' });
    }

    const orderId = `MBPAY_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
    const origin = req.headers.origin || (req.headers.host ? `https://${req.headers.host}` : '');
    const notifyUrl = process.env.SUNPAY_NOTIFY_URL || (origin ? `${origin}/api/payment-webhook` : '');
    const returnUrl = process.env.SUNPAY_RETURN_URL || origin || '';

    const payload = {
      mch_id: merchantId,
      order_id: orderId,
      amount: numericAmount.toFixed(2),
      channel_code: channelCode || 'UPI',
      notify_url: notifyUrl,
      return_url: returnUrl,
      customer_phone: String(phone || '9999999999')
    };

    payload.sign = generateSign(payload, secretKey);

    const sunpayRes = await fetch(payinUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const sunpayData = await sunpayRes.json().catch(() => ({}));

    const paymentUrl =
      sunpayData?.data?.pay_url ||
      sunpayData?.data?.payment_url ||
      sunpayData?.data?.url ||
      sunpayData?.pay_url ||
      sunpayData?.payment_url ||
      sunpayData?.url ||
      '';

    if (!sunpayRes.ok || !paymentUrl) {
      return res.status(502).json({
        error: sunpayData?.msg || sunpayData?.message || 'SunPay payment link generate nahi ho paya',
        details: sunpayData
      });
    }

    await supabase.from('deposits').insert({
      order_id: orderId,
      customer_id: String(customerId),
      amount: numericAmount,
      status: 'Pending',
      gateway: 'SunPay',
      gateway_order_id: String(sunpayData?.data?.order_id || sunpayData?.data?.id || ''),
      payment_url: paymentUrl
    });

    return res.status(200).json({
      success: true,
      orderId,
      paymentUrl
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Server error while creating payin' });
  }
}