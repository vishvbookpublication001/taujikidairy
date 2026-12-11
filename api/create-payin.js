import crypto from 'crypto';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { customerId, amount, customerName, customerPhone } = req.body || {};
    const numAmount = Number(amount);

    if (!numAmount || numAmount < 100 || numAmount > 100000) {
      return res.status(400).json({ error: 'Invalid recharge amount' });
    }

    const apiKey = process.env.SUNPAY_API_KEY;
    const apiSecret = process.env.SUNPAY_API_SECRET;
    const payinUrl = process.env.SUNPAY_PAYIN_URL;
    const merchantId = process.env.SUNPAY_MERCHANT_ID;

    if (!apiKey || !apiSecret || !payinUrl) {
      return res.status(500).json({
        error: 'Missing SunPay env vars: SUNPAY_API_KEY, SUNPAY_API_SECRET, SUNPAY_PAYIN_URL'
      });
    }

    const orderId = 'ORD_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
    const origin = req.headers.origin || 'https://taujikidairy.vercel.app';
    const returnUrl = `${origin}/?paid_order=${encodeURIComponent(orderId)}`;

    const payloadObj = {
      ...(merchantId ? { merchant_id: merchantId } : {}),
      order_id: orderId,
      amount: numAmount,
      customer_id: customerId || 'MB-1001',
      customer_name: customerName || 'Member',
      customer_phone: customerPhone || '',
      return_url: returnUrl
    };

    // Raw body string banakar HMAC-SHA256 signature generate karna
    const rawBody = JSON.stringify(payloadObj);
    const signature = crypto
      .createHmac('sha256', apiSecret)
      .update(rawBody)
      .digest('hex');

    const response = await fetch(payinUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'x-signature': signature
      },
      body: rawBody
    });

    const data = await response.json().catch(() => ({}));

    const paymentUrl =
      data.paymentUrl ||
      data.payment_url ||
      data.payUrl ||
      data.pay_url ||
      data.checkoutUrl ||
      data.checkout_url ||
      data.url ||
      data?.data?.paymentUrl ||
      data?.data?.payment_url ||
      data?.data?.payUrl ||
      data?.data?.url;

    if (!response.ok || !paymentUrl) {
      return res.status(400).json({
        error: data.message || data.error || 'Gateway did not return a payment URL',
        details: data
      });
    }

    return res.status(200).json({
      paymentUrl,
      orderId
    });
  } catch (err) {
    return res.status(500).json({
      error: err.message || 'Internal server error in create-payin'
    });
  }
}
