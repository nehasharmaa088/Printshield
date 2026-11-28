import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, CircleX, FileLock2, Fingerprint, Flame, LockKeyhole, Printer, QrCode, ShieldAlert } from 'lucide-react';
import { Navbar } from '../components/layout/Navbar';
import { Footer } from '../components/layout/Footer';

// Shared 4-stage lifecycle data used by the hero trust strip, defense pillars, and walkthrough steps.
const workflow = [
  { icon: FileLock2, title: 'Encrypted upload', proof: 'AES-256-GCM', intro: 'Your PDF stays encrypted while it waits in the station queue. The server stores its wrapped key separately.', step: 'Send your document', action: 'Choose one or more PDFs, select the pages and copies, then set orientation, color, and sides. Both devices see the same settings.' },
  { icon: QrCode, title: 'Room code handoff', proof: 'One print release per job', intro: 'Share one QR or six-digit room code for all your PDFs. The operator can print each file once, in order.', step: 'Share the room code', action: 'Copy the six-digit code beside the first file in your room. The operator pastes it into Incoming print jobs to open the room.' },
  { icon: Printer, title: 'Secure printing', proof: 'Direct printer connection', intro: 'The station sends the selected pages directly to its configured printer. The receiver handles the job entirely on the web.', step: 'Release to the printer', action: 'Review the page count and settings in the shared queue. Select Print to send the job and follow its status.' },
  { icon: Flame, title: 'Verified cleanup', proof: 'Signed receipt', intro: 'One minute after the printer accepts the job, the station expires its stored file and key. The receipt stays available to verify.', step: 'Verify the cleanup', action: 'Look for File expired beside the completed job. Open its signed receipt to check the recorded print and cleanup status.' },
];

/** Public landing page introducing PrintShield's encrypted workflow, privacy model, and entry points. */
export function LandingPage() {
  return <div className="ps-site">
    <Navbar />
    <main>
      {/* Hero section: primary value proposition, customer/operator entry links, and trust strip */}
      <section className="ps-hero ps-corners" aria-labelledby="home-title">
        <div className="ps-hero-body">
          <p className="ps-kicker"><LockKeyhole size={14}/> Privacy-first cybercafé printing</p>
          <h1 id="home-title">Your Documents.<br/><span>Your Control.</span></h1>
          <p className="ps-lede">Print confidential documents at a shared station. Choose your settings, hand off the job, and see when your file expires.</p>
          <div className="ps-actions"><Link className="ps-btn ps-light" to="/customer?focus=upload">Get started – Encrypt &amp; print <ArrowRight size={16}/></Link>
            <a className="ps-btn ps-dark" href="#how-it-works">How it works</a><Link className="ps-text-link" to="/operator">Operator kiosk</Link></div>
        </div>
        <div className="ps-trust">{workflow.map(({icon: Icon,proof}) => <span key={proof}><Icon size={16}/>{proof}</span>)}</div>
      </section>
      {/* Core cybersecurity pillars: four-card security architecture overview */}
      <section className="ps-section" id="protections"><div className="ps-container">
        <div className="ps-section-title"><p className="ps-kicker">Core cybersecurity pillars</p><h2>Four verifiable lines of defense</h2><p>Follow the protections your document receives from the queue to the printer.</p></div>
        <div className="ps-cards">{workflow.map(({icon: Icon,title,intro,proof}) => <article key={title} className="ps-card"><div className="ps-icon"><Icon size={23}/></div><h3>{title}</h3><p>{intro}</p><small><Fingerprint size={14}/>{proof}</small></article>)}</div>
      </div></section>
      {/* End-to-end walkthrough: numbered steps from upload to verified cleanup */}
      <section className="ps-section ps-band" id="how-it-works"><div className="ps-container">
        <div className="ps-section-title"><p className="ps-kicker">Workflow walkthrough</p><h2>How PrintShield works end-to-end</h2><p>Four steps from your personal device to the physical paper tray.</p></div>
        <ol className="ps-cards ps-steps">{workflow.map(({step,action},i) => <li className="ps-card" key={step}><div className="ps-step">0{i+1}</div><h3>{step}</h3><p>{action}</p></li>)}</ol>
      </div></section>
      {/* Privacy policy & threat model: digital guarantees vs. physical printer limitations */}
      <section className="ps-section" aria-labelledby="privacy-title"><div className="ps-container ps-privacy">
        <div className="ps-policy-title"><ShieldAlert size={30}/><div><p className="ps-kicker">Privacy policy</p><h2 id="privacy-title">Transparency &amp; privacy limitations</h2></div></div>
        <div className="ps-policy-grid">
          <article><h3><CheckCircle2 size={17}/>Digital protections</h3><ul><li><strong>Encrypted storage.</strong> Queued PDFs use a separate key for each document.</li><li><strong>Controlled release.</strong> A job can be sent once from its shared workspace.</li><li><strong>Automatic expiry.</strong> The server removes its stored copy after printing or when the retention deadline arrives.</li></ul></article>
          <article><h3><CircleX size={17}/>Physical limitations</h3><ul><li><strong>Printed pages.</strong> Anyone at the tray can read or photograph paper.</li><li><strong>Printer hardware.</strong> Each printer manages its own spool and internal storage.</li><li><strong>Shared networks.</strong> Use HTTPS for uploads on an untrusted network and collect your pages promptly.</li></ul></article>
        </div>
        {/* Expandable cryptographic specification summary */}
        <details className="ps-specs"><summary>Inspect cryptographic specs</summary><p>The server encrypts stored PDFs with AES-256-GCM, checks the SHA-256 document hash before sending pages to the printer, and signs the cleanup receipt with Ed25519.</p></details>
      </div></section>
      {/* Bottom call-to-action (CTA) */}
      <section className="ps-section ps-cta"><div className="ps-container">
        <h2>Take control of your public<br/> cybercafé printing</h2><p>Open a workspace to send your first PDF or check a job already in the queue.</p>
        <div className="ps-actions"><Link className="ps-btn ps-light" to="/customer?focus=upload">Start secure print job <ArrowRight size={16}/></Link><Link className="ps-btn ps-dark" to="/customer">Explore customer dashboard</Link></div>
      </div></section>
    </main><Footer/>
  </div>;
}
