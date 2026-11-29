import { ArrowRight, Globe2, Leaf } from "lucide-react";
import InstitutionForm from "./institution-form";
import styles from "./signin.module.css";

export const dynamic = "force-dynamic";

export default function SignIn() {
  return (
    <main className={styles.screen}>
      <section className={styles.panel} aria-labelledby="signin-title">
        <div className={styles.brand}><span className={styles.mark}><Leaf size={22} /></span>terra<span>trace</span></div>
        <h1 id="signin-title">Welcome to TerraTrace</h1>
        <p>Explore climate data, city digital twins, and campus resilience.</p>
        <a className={styles.primary} href="/?mode=demo">
          <Globe2 size={19} aria-hidden="true" /><span>Quick Login</span><ArrowRight size={18} aria-hidden="true" />
        </a>
        <p className={styles.detail}>Open the public demo. Saves stay in this browser.</p>
        <InstitutionForm poolId={process.env.TERRATRACE_USER_POOL ?? ""} clientId={process.env.TERRATRACE_CLIENT_ID ?? ""} />
      </section>
    </main>
  );
}
