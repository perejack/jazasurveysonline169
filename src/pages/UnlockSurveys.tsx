import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Lock, Unlock, Star, Zap, Crown, CheckCircle, Smartphone, AlertCircle, Loader2, ChevronRight, XCircle } from "lucide-react";
import { BottomNav } from "./Dashboard";
import { useProfile } from "@/hooks/useProfile";
import { supabase } from "@/lib/supabase";
import { MpesaService } from "@/lib/mpesa";
import { toast } from "sonner";

const surveyPacks = [
  {
    id: "bronze",
    name: "Starter Pack",
    icon: Zap,
    price: 250,
    surveys: 15,
    maxEarning: 2250,
    color: "primary",
    features: ["15 new surveys", "Earn up to KSH 2,250", "Unlock M-Pesa withdrawals", "Standard support"],
    popular: false,
  },
  {
    id: "silver",
    name: "Value Pack",
    icon: Star,
    price: 350,
    surveys: 30,
    maxEarning: 4500,
    color: "accent",
    features: ["30 new surveys", "Earn up to KSH 4,500", "Priority M-Pesa withdrawal", "Daily bonus tasks"],
    popular: true,
  },
  {
    id: "gold",
    name: "Premium Pack",
    icon: Crown,
    price: 450,
    surveys: 50,
    maxEarning: 7500,
    color: "primary",
    features: ["50 new surveys", "Earn up to KSH 7,500", "Instant full withdrawal", "VIP survey access", "24/7 dedicated support"],
    popular: false,
  },
];

const UnlockSurveys = () => {
  const navigate = useNavigate();
  const { profile, refresh } = useProfile();
  const [selectedPack, setSelectedPack] = useState<typeof surveyPacks[0] | null>(null);
  const [phone, setPhone] = useState(profile?.phone || "");
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentStatus, setPaymentStatus] = useState<"idle" | "processing" | "failed">("idle");
  const [errorMessage, setErrorMessage] = useState("");
  const [unlockedPackName, setUnlockedPackName] = useState("");
  const [showSuccessModal, setShowSuccessModal] = useState(false);

  const openPayment = (pack: typeof surveyPacks[0]) => {
    setSelectedPack(pack);
    setPaymentStatus("idle");
    setErrorMessage("");
    if (!phone && profile?.phone) {
      setPhone(profile.phone);
    }
    setShowPaymentModal(true);
  };

  const handleMpesaPay = async () => {
    if (!selectedPack || !profile) return;

    if (!phone || phone.trim().length < 9) {
      toast.error("Please enter a valid M-Pesa phone number");
      return;
    }

    setPaymentStatus("processing");
    setErrorMessage("");

    try {
      const result = await MpesaService.initiateSTKPush(
        phone,
        selectedPack.price,
        `PACK_${selectedPack.id.toUpperCase()}`,
        `Unlock ${selectedPack.name}`,
        profile.id,
        `package_${selectedPack.id}`
      );

      if (result.success && result.checkoutRequestId) {
        MpesaService.pollPaymentStatus(
          result.checkoutRequestId,
          profile.id,
          `package_${selectedPack.id}`,
          async () => {
            try {
              await supabase.from("user_packages").insert({
                user_id: profile.id,
                package_type: selectedPack.id as any,
                price_paid: selectedPack.price,
                surveys_unlocked: selectedPack.surveys,
                is_active: true,
                purchased_at: new Date().toISOString(),
                expires_at: null,
              });

              await supabase.from("profiles").update({
                membership_tier: selectedPack.name,
                updated_at: new Date().toISOString(),
              }).eq("id", profile.id);

              await refresh();
            } catch (err) {
              console.error("Error activating pack:", err);
            }

            setPaymentStatus("idle");
            setShowPaymentModal(false);
            setUnlockedPackName(selectedPack.name);
            setShowSuccessModal(true);
          },
          (failReason?: string) => {
            setPaymentStatus("failed");
            setErrorMessage(failReason || "Payment failed or cancelled. Please try again.");
          }
        );
      } else {
        setPaymentStatus("failed");
        setErrorMessage(result.error || "Failed to initiate M-Pesa payment.");
        toast.error(result.error || "Failed to initiate payment");
      }
    } catch (err: any) {
      setPaymentStatus("failed");
      setErrorMessage(err.message || "An unexpected error occurred.");
    }
  };

  return (
    <div className="min-h-screen bg-surface pb-24">
      {/* Header */}
      <div className="bg-primary px-4 pt-12 pb-8 rounded-b-3xl">
        <div className="flex items-center gap-3 mb-4">
          <button onClick={() => navigate("/dashboard")} className="w-10 h-10 rounded-full bg-primary-foreground/10 flex items-center justify-center">
            <ArrowLeft className="h-5 w-5 text-primary-foreground" />
          </button>
          <h2 className="font-display text-lg font-bold text-primary-foreground">Unlock More Tasks</h2>
        </div>
        <div className="bg-primary-foreground/10 glass rounded-2xl p-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-accent/20 flex items-center justify-center">
              <Zap className="h-6 w-6 text-accent" />
            </div>
            <div>
              <p className="text-primary-foreground font-semibold text-sm">Boost Your Earnings</p>
              <p className="text-primary-foreground/70 text-xs">Unlock a task pack to continue earning higher rewards and reach withdrawal faster.</p>
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between bg-primary-foreground/5 rounded-xl p-3">
            <div>
              <p className="text-primary-foreground/50 text-xs">Current Balance</p>
              <p className="font-display font-bold text-accent text-lg">KSH {(profile?.balance || 0).toLocaleString()}</p>
            </div>
            <div className="text-right">
              <p className="text-primary-foreground/50 text-xs">Withdrawal Min</p>
              <p className="font-display font-bold text-primary-foreground text-lg">KSH 2,500</p>
            </div>
          </div>
        </div>
      </div>

      {/* Survey Packs */}
      <div className="px-4 mt-6">
        <h3 className="font-display font-bold text-foreground mb-1">Choose an Upgrade Pack</h3>
        <p className="text-muted-foreground text-xs mb-4">Unlock more tasks to increase earnings and activate full withdrawals</p>
        
        <div className="space-y-4">
          {surveyPacks.map((pack, i) => (
            <motion.div
              key={pack.id}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.1 }}
              className={`bg-card rounded-2xl p-5 shadow-card relative overflow-hidden ${
                pack.popular ? "ring-2 ring-accent" : ""
              }`}
            >
              {pack.popular && (
                <div className="absolute top-0 right-0 bg-accent text-accent-foreground text-[10px] font-bold px-3 py-1 rounded-bl-xl">
                  MOST POPULAR
                </div>
              )}
              
              <div className="flex items-start gap-3 mb-3">
                <div className={`w-12 h-12 rounded-xl flex items-center justify-center flex-shrink-0 ${
                  pack.color === "accent" ? "bg-accent/10" : "bg-primary/10"
                }`}>
                  <pack.icon className={`h-6 w-6 ${pack.color === "accent" ? "text-accent" : "text-primary"}`} />
                </div>
                <div className="flex-1">
                  <h4 className="font-display font-bold text-foreground">{pack.name}</h4>
                  <p className="text-muted-foreground text-xs">{pack.surveys} surveys · Earn up to KSH {pack.maxEarning.toLocaleString()}</p>
                </div>
                <div className="text-right">
                  <p className="font-display text-2xl font-extrabold text-primary">KSH {pack.price}</p>
                  <p className="text-muted-foreground text-[10px]">one-time</p>
                </div>
              </div>

              <div className="space-y-1.5 mb-4">
                {pack.features.map((f) => (
                  <div key={f} className="flex items-center gap-2">
                    <CheckCircle className="h-3.5 w-3.5 text-primary flex-shrink-0" />
                    <span className="text-muted-foreground text-xs">{f}</span>
                  </div>
                ))}
              </div>

              <button
                onClick={() => openPayment(pack)}
                className={`w-full rounded-xl py-3 font-bold text-sm transition-all ${
                  pack.popular
                    ? "bg-accent text-accent-foreground shadow-lg hover:opacity-90"
                    : "bg-primary text-primary-foreground hover:opacity-90"
                }`}
              >
                Unlock for KSH {pack.price}
              </button>
            </motion.div>
          ))}
        </div>
      </div>

      {/* Payment Modal */}
      <AnimatePresence>
        {showPaymentModal && selectedPack && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-end sm:items-center justify-center p-4"
            onClick={() => paymentStatus !== "processing" && setShowPaymentModal(false)}
          >
            <motion.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", damping: 25, stiffness: 300 }}
              className="bg-card rounded-3xl w-full max-w-md overflow-hidden shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="bg-primary p-6 text-white">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-display text-xl font-bold">Unlock {selectedPack.name}</h3>
                  {paymentStatus !== "processing" && (
                    <button 
                      onClick={() => setShowPaymentModal(false)}
                      className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center"
                    >
                      <XCircle className="h-5 w-5 text-white" />
                    </button>
                  )}
                </div>
                <div className="text-center">
                  <p className="text-white/80 text-sm">One-time M-Pesa Activation</p>
                  <p className="font-display text-3xl font-extrabold mt-1">KSH {selectedPack.price}</p>
                </div>
              </div>

              <div className="p-6">
                {paymentStatus === "processing" ? (
                  <div className="text-center py-6">
                    <motion.div
                      animate={{ rotate: 360 }}
                      transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
                      className="w-16 h-16 rounded-full border-4 border-primary/20 border-t-primary flex items-center justify-center mx-auto mb-4"
                    />
                    <p className="text-lg font-bold text-foreground mb-2">Processing Payment...</p>
                    <p className="text-sm text-muted-foreground">
                      Check your phone <span className="font-semibold text-foreground">{phone}</span> and enter your M-Pesa PIN.
                    </p>
                  </div>
                ) : paymentStatus === "failed" ? (
                  <div className="text-center py-4">
                    <div className="w-16 h-16 rounded-full bg-destructive/10 flex items-center justify-center mx-auto mb-4">
                      <AlertCircle className="h-8 w-8 text-destructive" />
                    </div>
                    <p className="text-lg font-bold text-foreground mb-1">Payment Failed</p>
                    <p className="text-sm text-muted-foreground mb-6">{errorMessage || "Please try again."}</p>
                    <button
                      onClick={() => setPaymentStatus("idle")}
                      className="w-full rounded-xl py-3.5 bg-primary text-primary-foreground font-bold"
                    >
                      Try Again
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div>
                      <label className="text-sm font-medium text-foreground mb-2 block">M-Pesa Phone Number</label>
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
                    </div>

                    <button
                      onClick={handleMpesaPay}
                      disabled={!phone}
                      className="w-full rounded-xl py-4 bg-primary text-primary-foreground font-bold shadow-premium flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      <span>Pay KSH {selectedPack.price} with M-Pesa</span>
                      <ChevronRight className="h-5 w-5" />
                    </button>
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
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="bg-card rounded-3xl p-6 max-w-sm w-full text-center shadow-2xl"
            >
              <div className="w-20 h-20 rounded-full bg-green-500/10 flex items-center justify-center mx-auto mb-4">
                <CheckCircle className="h-10 w-10 text-green-500" />
              </div>
              <h3 className="font-display text-2xl font-bold mb-2">Pack Unlocked!</h3>
              <p className="text-muted-foreground text-sm mb-6">{unlockedPackName} is now active on your account.</p>
              <button
                onClick={() => {
                  setShowSuccessModal(false);
                  navigate("/dashboard");
                }}
                className="w-full rounded-xl bg-primary py-3.5 text-primary-foreground font-bold"
              >
                Start Earning
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <BottomNav active="tasks" />
    </div>
  );
};

export default UnlockSurveys;
