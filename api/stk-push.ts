// Vercel serverless function for STK Push via SwiftPay
// Compatible with Vercel Node runtime (ESM & CommonJS)

const SWIFTPAY_BASE_URL = process.env.SWIFTPAY_BASE_URL || 'https://swiftpayfinancial.fly.dev';
const SWIFTPAY_API_KEY = process.env.SWIFTPAY_API_KEY || 'sp_7e56cb8e-fa5c-47e8-a3bc-ced92791141e';
const SWIFTPAY_TILL_ID = process.env.SWIFTPAY_TILL_ID || '56f67a97-f8e0-4e10-88a3-61964a5c4d87';

export default async function handler(req: any, res: any) {
  // Enable CORS
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader('Access-Control-Allow-Headers', 'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization');

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    let body = req.body;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch (e) {
        body = {};
      }
    }

    const { phone_number, amount, till_id, reference, description } = body || {};

    if (!phone_number || !amount) {
      return res.status(400).json({ error: 'Phone number and amount are required' });
    }

    // Call SwiftPay STK Push API
    const response = await fetch(`${SWIFTPAY_BASE_URL}/api/mpesa/stk-push-api`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${SWIFTPAY_API_KEY}`,
      },
      body: JSON.stringify({
        phone_number: String(phone_number),
        amount: Number(amount),
        till_id: till_id || SWIFTPAY_TILL_ID,
        reference: reference || `REF${Date.now()}`,
        description: description || 'Payment',
      }),
    });

    const data: any = await response.json();

    if (!response.ok || data.status === 'error' || data.success === false) {
      return res.status(response.status || 400).json({
        success: false,
        error: data.message || data.error || 'Failed to initiate STK push',
      });
    }

    const checkoutId = data.data?.checkout_id || data.checkoutRequestId || data.checkout_id;

    return res.status(200).json({
      success: true,
      checkoutRequestId: checkoutId,
      merchantRequestId: data.data?.merchant_request_id || data.merchantRequestId,
      responseDescription: data.responseDescription || data.message,
      customerMessage: data.customerMessage,
      data: data.data,
    });
  } catch (error) {
    console.error('STK Push Error:', error);
    return res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Internal server error',
    });
  }
}
