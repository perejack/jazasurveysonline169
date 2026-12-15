import { defineConfig, Plugin } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { componentTagger } from "lovable-tagger";

// Dev plugin to serve /api/stk-push and /api/payment-status during Vite dev
function swiftPayDevPlugin(): Plugin {
  const SWIFTPAY_BASE_URL = 'https://swiftpayfinancial.fly.dev';
  const SWIFTPAY_API_KEY = 'sp_3b034286-6f16-4640-ad39-a3baea734dd8';
  const SWIFTPAY_TILL_ID = 'b04de468-47e7-4c7a-b0af-ab61758cdff2';

  return {
    name: 'swiftpay-dev-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url || '';
        
        if (url.startsWith('/api/stk-push')) {
          if (req.method === 'POST') {
            let bodyStr = '';
            req.on('data', (chunk) => { bodyStr += chunk; });
            req.on('end', async () => {
              try {
                const body = JSON.parse(bodyStr || '{}');
                const response = await fetch(`${SWIFTPAY_BASE_URL}/api/mpesa/stk-push-api`, {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${SWIFTPAY_API_KEY}`,
                  },
                  body: JSON.stringify({
                    phone_number: String(body.phone_number),
                    amount: Number(body.amount),
                    till_id: body.till_id || SWIFTPAY_TILL_ID,
                    reference: body.reference || `REF${Date.now()}`,
                    description: body.description || 'Payment',
                  }),
                });

                const data: any = await response.json();
                res.setHeader('Content-Type', 'application/json');
                res.statusCode = response.status;
                res.end(JSON.stringify({
                  success: response.ok && data.status !== 'error' && data.success !== false,
                  checkoutRequestId: data.data?.checkout_id || data.checkoutRequestId,
                  merchantRequestId: data.data?.merchant_request_id || data.merchantRequestId,
                  responseDescription: data.responseDescription || data.message,
                  data: data.data,
                }));
              } catch (e: any) {
                res.setHeader('Content-Type', 'application/json');
                res.statusCode = 500;
                res.end(JSON.stringify({ success: false, error: e.message }));
              }
            });
            return;
          }
        }

        if (url.startsWith('/api/payment-status')) {
          const parsedUrl = new URL(url, 'http://localhost');
          const checkoutId = parsedUrl.searchParams.get('checkoutRequestId') || parsedUrl.searchParams.get('checkoutId');
          try {
            const response = await fetch(`${SWIFTPAY_BASE_URL}/api/mpesa-verification-proxy`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ checkoutId }),
            });
            const data: any = await response.json();
            const successStatuses = ['completed', 'success', 'paid', 'succeeded'];
            const failedStatuses = ['failed', 'cancelled', 'rejected'];
            const status = data.payment?.status?.toLowerCase() || (data.success ? 'completed' : 'pending');

            res.setHeader('Content-Type', 'application/json');
            res.statusCode = response.status;
            res.end(JSON.stringify({
              success: true,
              status,
              resultCode: successStatuses.includes(status) ? 0 : (failedStatuses.includes(status) ? 1 : null),
              resultDesc: data.payment?.resultDesc || data.message,
              payment: data.payment,
            }));
          } catch (e: any) {
            res.setHeader('Content-Type', 'application/json');
            res.statusCode = 500;
            res.end(JSON.stringify({ success: false, error: e.message }));
          }
          return;
        }

        next();
      });
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  plugins: [
    react(), 
    swiftPayDevPlugin(),
    mode === "development" && componentTagger()
  ].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
