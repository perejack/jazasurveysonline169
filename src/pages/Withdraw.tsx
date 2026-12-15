import { useState, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useNavigate } from "react-router-dom";
import { 
  ArrowLeft, Smartphone, CheckCircle, Loader2, AlertCircle, 
  ShieldAlert, Star, Zap, Crown, Check, ChevronRight, XCircle, ArrowRight
} from "lucide-react";
import { BottomNav } from "./Dashboard";
import { useProfile } from "@/hooks/useProfile";
import { supabase } from "@/lib/supabase";
import { MpesaService } from "@/lib/mpesa";
import { toast } from "sonner";

interface UpgradePkg {
  name: string;
  type: "bronze" | "silver" | "gold";
  price: number;
  surveys: number;
  icon: typeof Star;
  gradient: string;
  popular?: boolean;
  features: string[];
}

const upgradePackages: UpgradePkg[] = [
  {
    name: "Bronze Upgrade",
    type: "bronze",
    price: 250,
    surveys: 15,
    icon: Star,
    gradient: "gradient-bronze",
    features: [
      "Unlocks M-Pesa withdrawals",
      "Withdraw up to KSH 10,000",
      "15 bonus surveys unlocked",
      "Standard payout queue",
    ],
    popular: false,
  },
  {
    name: "Silver Pro",
    type: "silver",
    price: 350,
    surveys: 30,
    icon: Zap,
    gradient: "gradient-silver",
    features: [
      "Priority M-Pesa withdrawals",
      "Withdraw up to KSH 25,000",
      "30 bonus surveys unlocked",
      "Fast 5-minute payout",
      "Daily bonus tasks",
    ],
    popular: true,
  },
  {
    name: "Gold Elite",
    type: "gold",
    price: 450,
    surveys: 50,
    icon: Crown,
    gradient: "gradient-gold",
    features: [
      "Instant full M-Pesa withdrawals",
      "Unlimited withdrawal limit",
      "50 bonus surveys unlocked",
      "VIP instant priority",
      "24/7 dedicated support",
    ],
    popular: false,
  },
];

const Withdraw = () => {
  const navigate = useNavigate();
  const { profile, refresh } = useProfile();
  const balance = profile?.balance || 0;
  const [amount, setAmount] = useState("");
  const [phone, setPhone] = useState(profile?.phone || "");
  const [step, setStep] = useState<"form" | "confirm" | "processing" | "success">("form");
  const [submitting, setSubmitting] = useState(false);

  // Upgrade & packages check
  const [hasUpgraded, setHasUpgraded] = useState(false);
  const [checkingUpgrades, setCheckingUpgrades] = useState(true);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [selectedPkgIndex, setSelectedPkgIndex] = useState(1); // Default to Silver Pro 350
  const [upgradePhone, setUpgradePhone] = useState(profile?.phone || "");
  const [upgradePaymentStatus, setUpgradePaymentStatus] = useState<"idle" | "processing" | "failed">("idle");
  const [upgradeErrorMessage, setUpgradeErrorMessage] = useState("");

  const minWithdrawal = 2500;
  const remainingToWithdraw = Math.max(0, minWithdrawal - balance);
  const hasReachedLimit = balance >= minWithdrawal;
  const numAmount = parseInt(amount) || balance;
  const isAmountValid = numAmount >= minWithdrawal && numAmount <= balance;

  const quickAmounts = [2500, 3000, 5000];

  const checkUserUpgrades = useCallback(async () => {
    if (!profile) return;
    try {
      const { data, error } = await supabase
        .from('user_packages')
        .select('id, package_type, is_active')
        .eq('user_id', profile.id)
        .eq('is_active', true);

      if (error) {
        console.warn('Error checking user_packages:', error);
      }

      const isTierUpgraded = Boolean(
        profile.membership_tier && 
        !['Starter', 'starter', 'Free', 'free', 'Bronze', 'bronze'].includes(profile.membership_tier)
      );

      const hasPaidPackages = Boolean(data && data.length > 0);
      const upgraded = hasPaidPackages || isTierUpgraded;
      setHasUpgraded(upgraded);
    } catch (err) {
      console.error('Error checking packages:', err);
    } finally {
      setCheckingUpgrades(false);
    }
  }, [profile]);

  useEffect(() => {
    checkUserUpgrades();
  }, [checkUserUpgrades]);

  useEffect(() => {
    if (profile?.phone && !phone) {
      setPhone(profile.phone);
    }
    if (profile?.phone && !upgradePhone) {
      setUpgradePhone(profile.phone);
    }
  }, [profile, phone, upgradePhone]);

  // When user clicks Withdraw button
  const handleWithdrawClick = () => {
    if (!hasReachedLimit) {
      toast.error(`Minimum withdrawal is KSH ${minWithdrawal.toLocaleString()}. Earn KSH ${remainingToWithdraw.toLocaleString()} more to withdraw.`);
      return;
    }

    const withdrawAmt = parseInt(amount) || balance;
    if (withdrawAmt < minWithdrawal || withdrawAmt > balance) {
      toast.error(`Please enter an amount between KSH ${minWithdrawal.toLocaleString()} and KSH ${balance.toLocaleString()}`);
      return;
    }

    if (!amount) {
      setAmount(withdrawAmt.toString());
    }

    // Check if free tier user is attempting to withdraw
    if (!hasUpgraded) {
      // Show Upgrade modal: account balance is too high for free tier to withdraw full amount
      setUpgradePhone(phone || profile?.phone || "");
      setUpgradePaymentStatus("idle");
      setUpgradeErrorMessage("");
      setShowUpgradeModal(true);
      return;
    }

    // Upgraded users proceed to confirm
    setStep("confirm");
  };

  // Handler for upgrading package directly from the modal via M-Pesa STK push
  const handlePackagePayment = async () => {
    if (!profile) {
      toast.error("Please sign in first");
      return;
    }

    if (!upgradePhone || upgradePhone.trim().length < 9) {
      toast.error("Please enter a valid M-Pesa phone number");
      return;
    }

    const pkg = upgradePackages[selectedPkgIndex];
    setUpgradePaymentStatus("processing");
    setUpgradeErrorMessage("");

    try {
      const result = await MpesaService.initiateSTKPush(
        upgradePhone,
        pkg.price,
        `PKG_${pkg.type.toUpperCase()}`,
        `Upgrade to ${pkg.name}`,
        profile.id,
        `package_${pkg.type}`
      );

      if (result.success && result.checkoutRequestId) {
        MpesaService.pollPaymentStatus(
          result.checkoutRequestId,
          profile.id,
          `package_${pkg.type}`,
          async () => {
            // Payment success callback
            try {
              // 1. Insert into user_packages
              await supabase.from('user_packages').insert({
                user_id: profile.id,
                package_type: pkg.type,
                price_paid: pkg.price,
                surveys_unlocked: pkg.surveys,
                is_active: true,
                purchased_at: new Date().toISOString(),
                expires_at: null,
              });

              // 2. Update membership_tier in profiles
              await supabase.from('profiles').update({
                membership_tier: pkg.name,
                updated_at: new Date().toISOString(),
              }).eq('id', profile.id);

              // 3. Unlock category tasks so user can complete more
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
              setHasUpgraded(true);
            } catch (saveErr) {
              console.error("Error saving package upgrade:", saveErr);
            }

            setShowUpgradeModal(false);
            setUpgradePaymentStatus("idle");
            toast.success(`${pkg.name} activated! Your full withdrawal is now unlocked.`);
            
            // Set amount to balance if not specified
            if (!amount) {
              setAmount(balance.toString());
            }
            // Move directly to withdrawal confirm so user can finalize their withdrawal
            setStep("confirm");
          },
          (failReason?: string) => {
            setUpgradePaymentStatus("failed");
            setUpgradeErrorMessage(failReason || "M-Pesa payment failed or was cancelled. Please try again.");
          }
        );
      } else {
        setUpgradePaymentStatus("failed");
        setUpgradeErrorMessage(result.error || "Failed to initiate M-Pesa payment.");
        toast.error(result.error || "Payment initiation failed");
      }
    } catch (err: any) {
      setUpgradePaymentStatus("failed");
      setUpgradeErrorMessage(err.message || "An unexpected error occurred.");
    }
  };

  const confirmWithdraw = async () => {
    if (!profile) return;
    
    setSubmitting(true);
    setStep("processing");
    
    try {
      // Create withdrawal record
      const { data: withdrawal, error: withdrawalError } = await supabase
        .from('withdrawals')
        .insert({
          user_id: profile.id,
          amount: parseInt(amount),
          phone_number: phone,
          status: 'processing',
          transaction_id: `TXN${Date.now()}`,
        })
        .select()
        .single();

      if (withdrawalError) throw withdrawalError;

      // Update user balance
      const { error: updateError } = await supabase
        .from('profiles')
        .update({
          balance: balance - parseInt(amount),
          total_withdrawn: (profile.total_withdrawn || 0) + parseInt(amount),
          updated_at: new Date().toISOString(),
        })
        .eq('id', profile.id);

      if (updateError) {
        // Rollback withdrawal if balance update fails
        await supabase.from('withdrawals').delete().eq('id', withdrawal.id);
        throw updateError;
      }

      await refresh();
      setStep("success");
      toast.success(`KSH ${amount} withdrawal initiated to ${phone}!`);
    } catch (err: any) {
      console.error('Withdrawal error:', err);
      toast.error(err.message || 'Failed to process withdrawal');
      setStep("form");
    } finally {
      setSubmitting(false);
    }
  };

  const activeUpgradePkg = upgradePackages[selectedPkgIndex];

  return (
    <div className="min-h-screen bg-surface pb-24">
      {/* Top Banner Header */}
      <div className="bg-primary px-4 pt-12 pb-8 rounded-b-3xl">
        <div className="flex items-center gap-3 mb-4">
          <button onClick={() => navigate(-1)} className="w-10 h-10 rounded-full bg-primary-foreground/10 flex items-center justify-center">
            <ArrowLeft className="h-5 w-5 text-primary-foreground" />
          </button>
          <h2 className="font-display text-lg font-bold text-primary-foreground">Withdraw to M-Pesa</h2>
        </div>
        <div className="text-center">
          <p className="text-primary-foreground/60 text-xs uppercase tracking-wider">Available Balance</p>
          <p className="font-display text-4xl font-extrabold text-accent mt-1">KSH {balance.toLocaleString()}</p>
          <p className="text-primary-foreground/50 text-xs mt-1">Minimum withdrawal: KSH {minWithdrawal.toLocaleString()}</p>
        </div>
      </div>

      <div className="px-4 mt-6">
        <AnimatePresence mode="wait">
          {step === "form" && (
            <motion.div key="form" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              
              {/* FLOW 1: When user has LESS than minimum withdrawal (limit not reached) */}
              {!hasReachedLimit && (
                <div className="bg-card rounded-2xl p-5 shadow-card border border-amber-500/20 mb-5">
                  <div className="flex items-start gap-3">
                    <div className="w-12 h-12 rounded-xl bg-amber-500/10 flex items-center justify-center flex-shrink-0">
                      <AlertCircle className="h-6 w-6 text-amber-500" />
                    </div>
                    <div className="flex-1">
                      <h3 className="font-display font-bold text-foreground text-base">Withdrawal Limit Not Reached</h3>
                      <p className="text-muted-foreground text-xs mt-1">
                        You need <span className="font-bold text-foreground">KSH {remainingToWithdraw.toLocaleString()}</span> more in tasks to unlock your withdrawal minimum of KSH {minWithdrawal.toLocaleString()}.
                      </p>
                    </div>
                  </div>

                  {/* Progress Bar */}
                  <div className="mt-4">
                    <div className="flex justify-between text-xs text-muted-foreground mb-1.5 font-medium">
                      <span>Current: KSH {balance.toLocaleString()}</span>
                      <span className="text-accent font-bold">Goal: KSH {minWithdrawal.toLocaleString()}</span>
                    </div>
                    <div className="w-full h-3 bg-muted rounded-full overflow-hidden">
                      <motion.div
                        className="h-full bg-gradient-to-r from-amber-500 to-orange-500 rounded-full"
                        initial={{ width: 0 }}
                        animate={{ width: `${Math.min((balance / minWithdrawal) * 100, 100)}%` }}
                        transition={{ duration: 0.8 }}
                      />
                    </div>
                    <div className="flex justify-between items-center mt-2 text-xs">
                      <span className="text-muted-foreground">Progress: {Math.round((balance / minWithdrawal) * 100)}%</span>
                      <span className="text-destructive font-semibold">KSH {remainingToWithdraw.toLocaleString()} remaining</span>
                    </div>
                  </div>

                  {/* Big Call to Action to Keep Tasking */}
                  <button
                    onClick={() => navigate("/dashboard")}
                    className="w-full mt-4 rounded-xl py-3.5 bg-gradient-to-r from-amber-500 to-orange-500 text-white font-bold text-sm shadow-lg hover:opacity-95 transition flex items-center justify-center gap-2"
                  >
                    <span>Keep Tasking (Earn KSH {remainingToWithdraw.toLocaleString()} More)</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              )}

              {/* FLOW 2: Withdrawal Input Card */}
              <div className="bg-card rounded-2xl p-5 shadow-card">
                <label className="text-sm font-semibold text-foreground block mb-2">Amount to Withdraw (KSH)</label>
                <input
                  type="number"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder={`Min ${minWithdrawal.toLocaleString()}`}
                  className="w-full rounded-xl border-2 border-border bg-surface px-4 py-3 text-lg font-display font-bold text-foreground focus:border-primary focus:outline-none transition"
                />

                <div className="flex gap-2 mt-3">
                  {quickAmounts.map((a) => (
                    <button
                      key={a}
                      onClick={() => setAmount(a.toString())}
                      className={`flex-1 rounded-xl py-2 text-sm font-semibold transition ${
                        amount === a.toString()
                          ? "bg-primary text-primary-foreground"
                          : "bg-surface text-foreground border border-border hover:bg-muted/50"
                      }`}
                    >
                      {a.toLocaleString()}
                    </button>
                  ))}
                </div>

                <label className="text-sm font-semibold text-foreground block mb-2 mt-5">M-Pesa Phone Number</label>
                <div className="flex items-center gap-2 rounded-xl border-2 border-border bg-surface px-4 py-3">
                  <Smartphone className="h-5 w-5 text-primary" />
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="e.g. 0712345678"
                    className="flex-1 bg-transparent text-foreground font-semibold focus:outline-none"
                  />
                </div>

                {/* Status indicator when balance is below limit */}
                {!hasReachedLimit ? (
                  <button
                    onClick={() => navigate("/dashboard")}
                    className="w-full mt-5 rounded-xl py-4 font-bold text-sm bg-muted text-muted-foreground flex items-center justify-center gap-2 hover:bg-muted/80 transition"
                  >
                    <span>Keep Tasking — KSH {remainingToWithdraw.toLocaleString()} Left to Withdraw</span>
                    <ChevronRight className="h-4 w-4" />
                  </button>
                ) : (
                  <button
                    onClick={handleWithdrawClick}
                    disabled={submitting}
                    className="w-full mt-5 rounded-xl py-4 font-bold text-sm bg-primary text-primary-foreground shadow-premium hover:opacity-90 transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                  >
                    <span>Withdraw to M-Pesa {amount ? `(KSH ${parseInt(amount).toLocaleString()})` : `(KSH ${balance.toLocaleString()})`}</span>
                    <ChevronRight className="h-5 w-5" />
                  </button>
                )}
              </div>
            </motion.div>
          )}

          {step === "confirm" && (
            <motion.div key="confirm" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
              <div className="bg-card rounded-2xl p-5 shadow-card">
                <h3 className="font-display font-bold text-lg text-foreground text-center mb-4">Confirm M-Pesa Withdrawal</h3>
                <div className="space-y-3 bg-surface rounded-xl p-4">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground text-sm">Withdrawal Amount</span>
                    <span className="font-bold text-foreground">KSH {parseInt(amount).toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground text-sm">Recipient Phone</span>
                    <span className="font-bold text-foreground">{phone}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground text-sm">M-Pesa Fee</span>
                    <span className="font-bold text-primary">FREE (KSH 0)</span>
                  </div>
                  <div className="border-t border-border pt-2 flex justify-between">
                    <span className="text-sm font-semibold text-foreground">Net Payout</span>
                    <span className="font-bold text-accent text-base">KSH {parseInt(amount).toLocaleString()}</span>
                  </div>
                </div>
                <div className="flex gap-3 mt-5">
                  <button
                    onClick={() => setStep("form")}
                    className="flex-1 rounded-xl py-3 border-2 border-border font-bold text-sm text-foreground hover:bg-muted"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={confirmWithdraw}
                    disabled={submitting}
                    className="flex-1 rounded-xl py-3 bg-primary text-primary-foreground font-bold text-sm shadow-premium disabled:opacity-50"
                  >
                    {submitting ? 'Processing...' : 'Confirm Withdrawal'}
                  </button>
                </div>
              </div>
            </motion.div>
          )}

          {step === "processing" && (
            <motion.div key="processing" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="text-center py-16">
              <motion.div
                animate={{ rotate: 360 }}
                transition={{ repeat: Infinity, duration: 1, ease: "linear" }}
                className="w-16 h-16 mx-auto mb-6 text-primary"
              >
                <Loader2 className="h-16 w-16" />
              </motion.div>
              <h3 className="font-display text-xl font-bold text-foreground mb-2">Processing Payout...</h3>
              <p className="text-muted-foreground text-sm">Transferring KSH {parseInt(amount).toLocaleString()} to {phone}</p>
              <p className="text-muted-foreground text-xs mt-2">You will receive an M-Pesa SMS confirmation shortly.</p>
            </motion.div>
          )}

          {step === "success" && (
            <motion.div key="success" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="text-center py-16">
              <motion.div
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                transition={{ type: "spring" }}
                className="w-20 h-20 rounded-full bg-primary/10 flex items-center justify-center mx-auto mb-6"
              >
                <CheckCircle className="h-10 w-10 text-primary" />
              </motion.div>
              <h3 className="font-display text-2xl font-bold text-foreground mb-2">Withdrawal Initiated!</h3>
              <p className="text-muted-foreground text-sm mb-1">KSH {parseInt(amount).toLocaleString()} sent to</p>
              <p className="font-bold text-foreground text-lg mb-6">{phone}</p>
              <button
                onClick={() => navigate("/dashboard")}
                className="rounded-full bg-primary px-8 py-3.5 text-primary-foreground font-bold shadow-premium"
              >
                Back to Dashboard
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* UPGRADE MODAL: Appears ONLY when user clicks withdraw with >= 2,500 on Free Tier */}
      <AnimatePresence>
        {showUpgradeModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-end sm:items-center justify-center p-4 overflow-y-auto"
            onClick={() => upgradePaymentStatus !== 'processing' && setShowUpgradeModal(false)}
          >
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="bg-card rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl my-auto"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 p-6 text-white">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="h-6 w-6 text-white" />
                    <span className="font-bold uppercase tracking-wider text-xs bg-white/20 px-2 py-0.5 rounded-full">
                      Account Tier Notice
                    </span>
                  </div>
                  {upgradePaymentStatus !== 'processing' && (
                    <button 
                      onClick={() => setShowUpgradeModal(false)}
                      className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center hover:bg-white/30"
                    >
                      <XCircle className="h-5 w-5 text-white" />
                    </button>
                  )}
                </div>

                <h3 className="font-display text-xl font-bold">
                  Account Balance Exceeds Free Tier Limit
                </h3>
                <p className="text-white/90 text-xs mt-1">
                  Your balance of <span className="font-extrabold text-white">KSH {balance.toLocaleString()}</span> is too high for a Free Tier account to withdraw the full amount. Upgrade your package below to unlock direct M-Pesa withdrawal.
                </p>
              </div>

              {/* Body */}
              <div className="p-6">
                {upgradePaymentStatus === 'processing' ? (
                  <div className="text-center py-6">
                    <motion.div
                      animate={{ rotate: 360 }}
                      transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
                      className="w-16 h-16 rounded-full border-4 border-primary/20 border-t-primary flex items-center justify-center mx-auto mb-4"
                    />
                    <p className="text-lg font-bold text-foreground mb-2">Processing M-Pesa STK Push...</p>
                    <p className="text-sm text-muted-foreground">
                      Check your phone <span className="font-semibold text-foreground">{upgradePhone}</span> and enter your M-Pesa PIN.
                    </p>
                    <p className="text-xs text-muted-foreground mt-4 animate-pulse">
                      Waiting for payment confirmation...
                    </p>
                  </div>
                ) : upgradePaymentStatus === 'failed' ? (
                  <div className="text-center py-4">
                    <div className="w-16 h-16 rounded-full bg-destructive/10 flex items-center justify-center mx-auto mb-4">
                      <AlertCircle className="h-8 w-8 text-destructive" />
                    </div>
                    <p className="text-lg font-bold text-foreground mb-1">Payment Failed</p>
                    <p className="text-sm text-muted-foreground mb-6">
                      {upgradeErrorMessage || "Failed to complete M-Pesa payment. Please check your balance and try again."}
                    </p>
                    <button
                      onClick={() => setUpgradePaymentStatus('idle')}
                      className="w-full rounded-xl py-3.5 bg-primary text-primary-foreground font-bold shadow-premium"
                    >
                      Try Again
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Select an Upgrade Package (250 / 350 / 450):
                    </p>

                    {/* The 3 Upgrade Packages (250, 350, 450) */}
                    <div className="space-y-2.5">
                      {upgradePackages.map((pkg, idx) => {
                        const Icon = pkg.icon;
                        const isSelected = selectedPkgIndex === idx;
                        return (
                          <div
                            key={pkg.type}
                            onClick={() => setSelectedPkgIndex(idx)}
                            className={`p-3.5 rounded-2xl cursor-pointer border-2 transition-all relative ${
                              isSelected
                                ? "border-primary bg-primary/5 shadow-sm"
                                : "border-border hover:border-primary/40 bg-surface"
                            }`}
                          >
                            {pkg.popular && (
                              <span className="absolute -top-2.5 right-4 bg-accent text-accent-foreground text-[10px] font-bold px-2 py-0.5 rounded-full">
                                Recommended
                              </span>
                            )}
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-3">
                                <div className={`w-10 h-10 rounded-xl ${pkg.gradient} flex items-center justify-center text-white flex-shrink-0`}>
                                  <Icon className="h-5 w-5" />
                                </div>
                                <div>
                                  <p className="font-bold text-foreground text-sm">{pkg.name}</p>
                                  <p className="text-[11px] text-muted-foreground">{pkg.surveys} Bonus Surveys · Priority Payout</p>
                                </div>
                              </div>
                              <div className="text-right">
                                <p className="font-display font-extrabold text-base text-primary">KSH {pkg.price}</p>
                                <p className="text-[10px] text-muted-foreground">one-time</p>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* M-Pesa Phone Number input */}
                    <div>
                      <label className="text-xs font-medium text-foreground mb-1.5 block">
                        M-Pesa Phone Number for STK Push
                      </label>
                      <div className="relative">
                        <Smartphone className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                        <input
                          type="tel"
                          value={upgradePhone}
                          onChange={(e) => setUpgradePhone(e.target.value)}
                          placeholder="e.g. 0712345678"
                          className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-muted border-0 focus:ring-2 focus:ring-primary text-sm font-medium"
                        />
                      </div>
                    </div>

                    {/* Action button */}
                    <button
                      onClick={handlePackagePayment}
                      disabled={!upgradePhone}
                      className="w-full rounded-xl py-3.5 bg-gradient-to-r from-amber-500 to-orange-500 text-white font-bold text-sm shadow-premium hover:opacity-95 transition flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      <span>Pay KSH {activeUpgradePkg.price} & Unlock Full Withdrawal</span>
                      <ChevronRight className="h-4 w-4" />
                    </button>

                    <p className="text-[11px] text-center text-muted-foreground">
                      Safe & instant M-Pesa STK push. Enter your PIN on your phone to complete.
                    </p>
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <BottomNav active="wallet" />
    </div>
  );
};

export default Withdraw;
