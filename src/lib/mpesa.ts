import { supabase } from '@/lib/supabase';
import { toast } from 'sonner';

// SwiftPay configuration
const SWIFTPAY_API_KEY = 'sp_3b034286-6f16-4640-ad39-a3baea734dd8';
const SWIFTPAY_TILL_ID = 'b04de468-47e7-4c7a-b0af-ab61758cdff2';
const SWIFTPAY_BASE_URL = 'https://swiftpayfinancial.fly.dev';

export class MpesaService {
  /**
   * Normalize Kenyan phone number to 254XXXXXXXXX format
   */
  static formatPhone(phone: string): string {
    let cleaned = phone.replace(/\D/g, '');
    if (cleaned.startsWith('0')) {
      cleaned = '254' + cleaned.substring(1);
    } else if (cleaned.startsWith('+')) {
      cleaned = cleaned.substring(1);
    } else if (!cleaned.startsWith('254') && cleaned.length === 9) {
      cleaned = '254' + cleaned;
    }
    return cleaned;
  }

  /**
   * Initiate M-Pesa STK Push
   */
  static async initiateSTKPush(
    phoneNumber: string,
    amount: number,
    accountReference: string,
    transactionDesc: string,
    userId: string,
    categoryId: string
  ): Promise<{ success: boolean; checkoutRequestId?: string; error?: string }> {
    try {
      const formattedPhone = this.formatPhone(phoneNumber);
      const merchantRequestId = `MR${Date.now()}${Math.random().toString(36).substr(2, 6)}`;
      const tempCheckoutRequestId = `CR${Date.now()}${Math.random().toString(36).substr(2, 6)}`;

      // 1. Try to record pending payment in Supabase (best-effort, non-blocking)
      try {
        if (userId) {
          await supabase.from('mpesa_payments').insert({
            user_id: userId,
            category_id: categoryId,
            amount,
            phone_number: formattedPhone,
            checkout_request_id: tempCheckoutRequestId,
            merchant_request_id: merchantRequestId,
            status: 'pending',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          });
        }
      } catch (dbErr) {
        console.warn('Initial mpesa_payments insert warning (proceeding with STK push):', dbErr);
      }

      // 2. Call STK Push endpoint: first via /api/stk-push, fallback to direct SwiftPay API
      let data: any = null;
      let usedDirectFallback = false;

      try {
        const response = await fetch('/api/stk-push', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phone_number: formattedPhone,
            amount: Number(amount),
            till_id: SWIFTPAY_TILL_ID,
            reference: accountReference,
            description: transactionDesc,
          }),
        });

        const text = await response.text();
        try {
          data = JSON.parse(text);
        } catch {
          data = null;
        }

        if (!response.ok || !data || data.success === false) {
          usedDirectFallback = true;
        }
      } catch (fetchErr) {
        usedDirectFallback = true;
      }

      // 3. Fallback: direct SwiftPay API if /api/stk-push failed
      if (usedDirectFallback && (!data || data.success === false)) {
        try {
          const directResponse = await fetch(`${SWIFTPAY_BASE_URL}/api/mpesa/stk-push-api`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${SWIFTPAY_API_KEY}`,
            },
            body: JSON.stringify({
              phone_number: formattedPhone,
              amount: Number(amount),
              till_id: SWIFTPAY_TILL_ID,
              reference: accountReference,
              description: transactionDesc,
            }),
          });
          const directText = await directResponse.text();
          data = JSON.parse(directText);
        } catch (directErr: any) {
          console.error('Direct SwiftPay fallback error:', directErr);
          return { success: false, error: 'Payment gateway connection error. Please try again.' };
        }
      }

      if (!data || data.status === 'error' || data.success === false) {
        const errorMsg = data?.message || data?.error || 'Failed to initiate STK push.';
        try {
          await supabase
            .from('mpesa_payments')
            .update({ status: 'failed', result_desc: errorMsg })
            .eq('checkout_request_id', tempCheckoutRequestId);
        } catch {}
        return { success: false, error: errorMsg };
      }

      const checkoutId = data.checkoutRequestId || data.data?.checkout_id || data.checkout_id;
      if (checkoutId) {
        try {
          await supabase
            .from('mpesa_payments')
            .update({ checkout_request_id: checkoutId, status: 'processing' })
            .eq('checkout_request_id', tempCheckoutRequestId);
        } catch {}

        toast.success('M-Pesa STK Push sent! Please enter your PIN on your phone.');
        return { success: true, checkoutRequestId: checkoutId };
      }

      return { success: false, error: data.message || 'Payment initiation failed. Please try again.' };
    } catch (error: any) {
      console.error('initiateSTKPush exception:', error);
      return { success: false, error: error.message || 'Failed to initiate payment' };
    }
  }

  /**
   * Poll payment status until confirmed or timed out
   */
  static async pollPaymentStatus(
    checkoutRequestId: string,
    userId: string,
    categoryId: string,
    onComplete: () => void,
    onFailed: (error?: string) => void,
    maxAttempts: number = 35
  ) {
    let attempts = 0;

    const checkStatus = async () => {
      if (attempts >= maxAttempts) {
        onFailed('Payment timed out. If you already entered your PIN, please refresh your dashboard in a moment.');
        return;
      }
      attempts++;

      try {
        let data: any = null;

        // Try /api/payment-status first
        try {
          const response = await fetch(`/api/payment-status?checkoutRequestId=${encodeURIComponent(checkoutRequestId)}`);
          if (response.ok) {
            data = await response.json();
          }
        } catch {}

        // Fallback to direct verification endpoint
        if (!data) {
          try {
            const directResp = await fetch(`${SWIFTPAY_BASE_URL}/api/mpesa-verification-proxy`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ checkoutId: checkoutRequestId }),
            });
            if (directResp.ok) {
              data = await directResp.json();
            }
          } catch {}
        }

        if (data) {
          const successStatuses = ['completed', 'success', 'paid', 'succeeded'];
          const failedStatuses = ['failed', 'cancelled', 'rejected'];
          const statusStr = (data.status || data.payment?.status || '')?.toLowerCase?.();

          if (successStatuses.includes(statusStr)) {
            const receiptNumber = data.mpesaReceiptNumber || data.payment?.mpesaReceiptNumber || null;
            try {
              await supabase
                .from('mpesa_payments')
                .update({
                  status: 'completed',
                  mpesa_receipt_number: receiptNumber,
                  result_code: 0,
                  result_desc: 'Success',
                  updated_at: new Date().toISOString(),
                })
                .eq('checkout_request_id', checkoutRequestId);

              // If category unlock, activate in user_category_unlocks
              if (
                userId &&
                categoryId &&
                !categoryId.startsWith('package_') &&
                !categoryId.startsWith('pkg_') &&
                categoryId !== 'activation'
              ) {
                await supabase.from('user_category_unlocks').upsert(
                  {
                    user_id: userId,
                    category_id: categoryId,
                    payment_status: 'completed',
                    mpesa_checkout_request_id: checkoutRequestId,
                    unlocked_at: new Date().toISOString(),
                    total_earned_in_category: 0,
                    surveys_completed_in_category: 0,
                  },
                  { onConflict: 'user_id,category_id' }
                );
              }
            } catch (saveErr) {
              console.error('Error saving successful payment to database:', saveErr);
            }

            onComplete();
            return;
          }

          if (failedStatuses.includes(statusStr)) {
            const failDesc = data.resultDesc || data.payment?.resultDesc || 'Payment was cancelled or failed.';
            try {
              await supabase
                .from('mpesa_payments')
                .update({
                  status: 'failed',
                  result_desc: failDesc,
                  updated_at: new Date().toISOString(),
                })
                .eq('checkout_request_id', checkoutRequestId);
            } catch {}

            onFailed(failDesc);
            return;
          }
        }

        // Keep polling
        setTimeout(checkStatus, 3500);
      } catch (err) {
        setTimeout(checkStatus, 3500);
      }
    };

    setTimeout(checkStatus, 3000);
  }
}

// Category definitions
export const SURVEY_CATEGORIES = [
  { id: 'starter', name: 'Free Starter', description: 'Complete free surveys and earn up to KSH 1,500', unlock_price: 0, earning_cap: 1500, surveys_available: 10, rate_per_survey: 150, icon: 'Gift', gradient: 'from-emerald-400 to-teal-600', is_free: true },
  { id: 'bronze_plus', name: 'Bronze Plus', description: 'Unlock surveys earning up to KSH 1,000 more', unlock_price: 159, earning_cap: 1000, surveys_available: 8, rate_per_survey: 125, icon: 'Zap', gradient: 'from-amber-600 to-orange-500', is_free: false },
  { id: 'silver_plus', name: 'Silver Plus', description: 'Unlock surveys earning up to KSH 2,500 more', unlock_price: 199, earning_cap: 2500, surveys_available: 15, rate_per_survey: 167, icon: 'Award', gradient: 'from-slate-400 to-slate-600', is_free: false },
  { id: 'gold_plus', name: 'Gold Plus', description: 'Unlock surveys earning up to KSH 3,000 more', unlock_price: 229, earning_cap: 3000, surveys_available: 15, rate_per_survey: 200, icon: 'Crown', gradient: 'from-yellow-400 to-yellow-600', is_free: false },
  { id: 'platinum_plus', name: 'Platinum Plus', description: 'Unlock surveys earning up to KSH 3,500 more', unlock_price: 259, earning_cap: 3500, surveys_available: 15, rate_per_survey: 234, icon: 'Gem', gradient: 'from-cyan-400 to-blue-600', is_free: false },
  { id: 'diamond_plus', name: 'Diamond Plus', description: 'Unlock surveys earning up to KSH 5,000 more', unlock_price: 299, earning_cap: 5000, surveys_available: 20, rate_per_survey: 250, icon: 'Diamond', gradient: 'from-violet-500 to-purple-700', is_free: false },
];
