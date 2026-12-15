import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useNavigate } from "react-router-dom";
import { 
  ArrowLeft, Check, Star, Zap, Crown, Loader2, 
  Smartphone, AlertCircle, CheckCircle, ChevronRight, XCircle 
} from "lucide-react";
import { useProfile } from "@/hooks/useProfile";
import { supabase } from "@/lib/supabase";
import { MpesaService } from "@/lib/mpesa";
import { toast } from "sonner";

const packages = [
  {
    name: "Bronze",
    type: "bronze" as const,
    price: 250,
    surveys: 15,
    icon: Star,
    gradient: "gradient-bronze",
    features: [
      "Access to standard surveys",
      "Earn KSH 150 per survey",
      "15 bonus surveys",
      "M-Pesa withdrawal",
      "Basic support",
    ],
    popular: false,
  },
  {
    name: "Silver",
    type: "silver" as const,
    price: 350,
    surveys: 30,
    icon: Zap,
    gradient: "gradient-silver",
    features: [
      "Access to premium surveys",
      "Earn KSH 200 per survey",
      "30 bonus surveys",
      "Priority M-Pesa withdrawal",
      "Daily bonus tasks",
      "Priority support",
    ],
    popular: true,
  },
  {
    name: "Gold",
    type: "gold" as const,
    price: 450,
    surveys: 50,
    icon: Crown,
    gradient: "gradient-gold",
    features: [
      "Access to ALL surveys",
      "Earn KSH 300 per survey",
      "50 bonus surveys",
      "Instant M-Pesa withdrawal",
      "Exclusive daily bonuses",
      "VIP support",
      "Early access to new surveys",
    ],
    popular: false,
  },
];

const Packages = () => {
  const navigate = useNavigate();
  const { profile, refresh } = useProfile();
  const [selected, setSelected] = useState(1);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [phone, setPhone] = useState(profile?.phone || "");
  const [paymentStatus, setPaymentStatus] = useState<'idle' | 'processing' | 'failed'>('idle');
  const [errorMessage, setErrorMessage] = useState("");

  const activePkg = packages[selected];

  const openPayment = (index: number) => {
    setSelected(index);
    setPaymentStatus('idle');
    setErrorMessage("");
    if (!phone && profile?.phone) {
      setPhone(profile.phone);
    }
    setShowPaymentModal(true);
  };

  const handleMpesaPay = async () => {
    if (!profile) {
      toast.error("Please sign in first");
      return;
    }

    if (!phone || phone.trim().length < 9) {
      toast.error("Please enter a valid M-Pesa phone number");
      return;
    }

    const pkg = activePkg;
    setPaymentStatus('processing');
    setErrorMessage("");

    try {
      const result = await MpesaService.initiateSTKPush(
        phone,
        pkg.price,
        `PKG_${pkg.type.toUpperCase()}`,
        `Upgrade to ${pkg.name} Package`,
        profile.id,
        `package_${pkg.type}`
      );

      if (result.success && result.checkoutRequestId) {
        // Poll for payment completion
        MpesaService.pollPaymentStatus(
          result.checkoutRequestId,
          profile.id,
          `package_${pkg.type}`,
          async () => {
            // Payment Success callback
            try {
              // 1. Create user package record
              await supabase.from('user_packages').insert({
                user_id: profile.id,
                package_type: pkg.type,
                price_paid: pkg.price,
                surveys_unlocked: pkg.surveys,
                is_active: true,
                purchased_at: new Date().toISOString(),
                expires_at: null,
              });

              // 2. Update membership tier in profile
              await supabase.from('profiles').update({
                membership_tier: pkg.name,
                updated_at: new Date().toISOString(),
              }).eq('id', profile.id);

              // 3. Unlock tasks/categories so user can complete new surveys and earn more
              const categoriesToUnlock = pkg.type === 'bronze' 
                ? ['bronze_plus']
                : pkg.type === 'silver'
                ? ['bronze_plus', 'silver_plus']
                : ['bronze_plus', 'silver_plus', 'gold_plus', 'platinum_plus', 'diamond_plus'];

              for (const catId of categoriesToUnlock) {
                await supabase.from('user_category_unlocks').upsert({
                  user_id: profile.id,
                  category_id: catId,
                  payment_status: 'completed',
                  mpesa_checkout_request_id: result.checkoutRequestId,
                  unlocked_at: new Date().toISOString(),
                  total_earned_in_category: 0,
                  surveys_completed_in_category: 0,
                }, { onConflict: 'user_id,category_id' });
              }

              await refresh();
            } catch (saveErr) {
              console.error("Failed to update profile after payment:", saveErr);
            }

            setPaymentStatus('idle');
            setShowPaymentModal(false);
            setShowSuccessModal(true);
          },
          (failReason?: string) => {
            // Payment Failure callback
            setPaymentStatus('failed');
            setErrorMessage(failReason || "Payment was cancelled or failed. Please try again.");
          }
        );
      } else {
        setPaymentStatus('failed');
        setErrorMessage(result.error || "Failed to initiate M-Pesa payment.");
        toast.error(result.error || "Payment initiation failed");
      }
    } catch (err: any) {
      setPaymentStatus('failed');
      setErrorMessage(err.message || "An unexpected error occurred.");
    }
  };

  return (
    <div className="min-h-screen bg-surface pb-12">
      {/* Header */}
      <div className="bg-primary px-4 pt-12 pb-8 rounded-b-3xl">
        <div className="flex items-center gap-3 mb-4">
          <button onClick={() => navigate(-1)} className="w-10 h-10 rounded-full bg-primary-foreground/10 flex items-center justify-center">
            <ArrowLeft className="h-5 w-5 text-primary-foreground" />
          </button>
          <h2 className="font-display text-lg font-bold text-primary-foreground">Level Up</h2>
        </div>
        <p className="text-primary-foreground/70 text-sm">Choose a package to unlock higher-paying surveys and exclusive features.</p>
      </div>

      {/* Package Cards */}
      <div className="px-4 -mt-4 space-y-4">
        {packages.map((pkg, i) => (
          <motion.div
            key={pkg.name}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.1 }}
            onClick={() => setSelected(i)}
            className={`relative bg-card rounded-2xl overflow-hidden shadow-card cursor-pointer transition-all ${
              selected === i ? "ring-2 ring-primary shadow-premium" : ""
            }`}
          >
            {pkg.popular && (
              <div className="absolute top-0 right-0 bg-accent text-accent-foreground text-xs font-bold px-3 py-1 rounded-bl-xl">
                Most Popular
              </div>
            )}
            <div className={`${pkg.gradient} p-4 flex items-center gap-3`}>
              <div className="w-12 h-12 rounded-xl bg-card/20 backdrop-blur flex items-center justify-center">
                <pkg.icon className="h-6 w-6 text-primary-foreground" />
              </div>
              <div>
                <h3 className="font-display text-xl font-bold text-primary-foreground">{pkg.name}</h3>
                <p className="font-display text-2xl font-extrabold text-primary-foreground">
                  KSH {pkg.price}
                  <span className="text-sm font-normal text-primary-foreground/60"> /month</span>
                </p>
              </div>
            </div>
            <div className="p-4 space-y-2.5">
              {pkg.features.map((f) => (
                <div key={f} className="flex items-center gap-2">
                  <Check className="h-4 w-4 text-primary flex-shrink-0" />
                  <span className="text-sm text-foreground">{f}</span>
                </div>
              ))}
            </div>
            <div className="px-4 pb-4">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  openPayment(i);
                }}
                className={`w-full rounded-xl py-3 font-bold text-sm transition ${
                  selected === i
                    ? "bg-primary text-primary-foreground shadow-premium hover:opacity-95"
                    : "bg-muted text-muted-foreground hover:bg-muted/80"
                }`}
              >
                {selected === i ? `Upgrade to ${pkg.name} - KSH ${pkg.price}` : `Select ${pkg.name}`}
              </button>
            </div>
          </motion.div>
        ))}
      </div>

      {/* M-Pesa Payment Modal */}
      <AnimatePresence>
        {showPaymentModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-end sm:items-center justify-center p-4"
            onClick={() => paymentStatus !== 'processing' && setShowPaymentModal(false)}
          >
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="bg-card rounded-3xl w-full max-w-md overflow-hidden shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className={`${activePkg.gradient} p-6`}>
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-display text-xl font-bold text-white">
                    Upgrade to {activePkg.name}
                  </h3>
                  {paymentStatus !== 'processing' && (
                    <button 
                      onClick={() => setShowPaymentModal(false)}
                      className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center"
                    >
                      <XCircle className="h-5 w-5 text-white" />
                    </button>
                  )}
                </div>
                
                <div className="text-center">
                  <p className="text-white/80 text-sm">Package Activation</p>
                  <p className="text-white font-display text-3xl font-extrabold mt-1">
                    KSH {activePkg.price}
                  </p>
                </div>
              </div>

              {/* Modal Body */}
              <div className="p-6">
                {paymentStatus === 'processing' ? (
                  <div className="text-center py-6">
                    <motion.div
                      animate={{ rotate: 360 }}
                      transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
                      className="w-16 h-16 rounded-full border-4 border-primary/20 border-t-primary flex items-center justify-center mx-auto mb-4"
                    />
                    <p className="text-lg font-bold text-foreground mb-2">Processing Payment...</p>
                    <p className="text-sm text-muted-foreground">
                      Check your phone <span className="font-semibold text-foreground">{phone}</span> and enter your M-Pesa PIN to complete payment.
                    </p>
                    <p className="text-xs text-muted-foreground mt-4 animate-pulse">
                      Waiting for M-Pesa confirmation...
                    </p>
                  </div>
                ) : paymentStatus === 'failed' ? (
                  <div className="text-center py-4">
                    <div className="w-16 h-16 rounded-full bg-destructive/10 flex items-center justify-center mx-auto mb-4">
                      <AlertCircle className="h-8 w-8 text-destructive" />
                    </div>
                    <p className="text-lg font-bold text-foreground mb-1">Payment Unsuccessful</p>
                    <p className="text-sm text-muted-foreground mb-6">
                      {errorMessage || "Payment could not be completed. Please try again."}
                    </p>
                    <button
                      onClick={() => setPaymentStatus('idle')}
                      className="w-full rounded-xl py-3.5 bg-primary text-primary-foreground font-bold shadow-premium"
                    >
                      Try Again
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div>
                      <label className="text-sm font-medium text-foreground mb-2 block">
                        M-Pesa Phone Number
                      </label>
                      <div className="relative">
                        <Smartphone className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
                        <input
                          type="tel"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="e.g. 0712345678"
                          className="w-full pl-12 pr-4 py-3 rounded-xl bg-muted border-0 focus:ring-2 focus:ring-primary font-medium"
                        />
                      </div>
                      <p className="text-xs text-muted-foreground mt-2">
                        You'll receive an M-Pesa STK push prompt on this phone.
                      </p>
                    </div>

                    <div className="bg-muted rounded-xl p-4 space-y-2">
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground">Selected Package</span>
                        <span className="font-bold text-foreground">{activePkg.name}</span>
                      </div>
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground">Bonus Surveys</span>
                        <span className="font-bold text-accent">{activePkg.surveys} Surveys</span>
                      </div>
                      <div className="border-t border-border pt-2 flex justify-between">
                        <span className="font-medium text-foreground">Total to Pay</span>
                        <span className="font-bold text-primary text-base">
                          KSH {activePkg.price}
                        </span>
                      </div>
                    </div>

                    <button
                      onClick={handleMpesaPay}
                      disabled={!phone}
                      className="w-full rounded-xl py-4 bg-primary text-primary-foreground font-bold shadow-premium hover:opacity-90 transition flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      <span>Pay KSH {activePkg.price} with M-Pesa</span>
                      <ChevronRight className="h-5 w-5" />
                    </button>

                    <p className="text-xs text-center text-muted-foreground">
                      Secured by M-Pesa STK Push. Enter your PIN when prompted on your phone.
                    </p>
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Success Modal */}
      <AnimatePresence>
        {showSuccessModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              transition={{ type: "spring", damping: 25, stiffness: 300 }}
              className="bg-card rounded-3xl p-6 max-w-sm w-full shadow-2xl border border-border text-center"
            >
              <div className="flex justify-center mb-6">
                <motion.div
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  transition={{ delay: 0.1, type: "spring", stiffness: 200 }}
                  className="w-24 h-24 rounded-full bg-gradient-to-br from-green-400 to-emerald-600 flex items-center justify-center shadow-lg shadow-green-500/30"
                >
                  <CheckCircle className="h-12 w-12 text-white" />
                </motion.div>
              </div>

              <h3 className="font-display text-2xl font-bold text-foreground mb-2">
                Upgrade Complete!
              </h3>
              <p className="text-muted-foreground mb-4">
                You are now upgraded to the <span className="font-bold text-foreground">{activePkg.name}</span> package.
              </p>

              <div className="bg-muted/50 rounded-2xl p-4 mb-6 text-left space-y-1">
                <p className="text-sm font-semibold text-foreground">🎉 Your perks are active:</p>
                <p className="text-xs text-muted-foreground">• {activePkg.surveys} bonus surveys unlocked</p>
                <p className="text-xs text-muted-foreground">• Higher survey earning rates</p>
                <p className="text-xs text-muted-foreground">• Fast M-Pesa withdrawal priority</p>
              </div>

              <button
                onClick={() => {
                  setShowSuccessModal(false);
                  navigate('/dashboard');
                }}
                className="w-full rounded-xl bg-primary py-3.5 text-sm font-bold text-primary-foreground shadow-lg hover:opacity-90 transition"
              >
                Go to Dashboard
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default Packages;
