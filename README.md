# 🛡️ PrintShield

### Privacy-First Cybercafé Printing System

*Your Documents. Your Privacy. Your Control.*

---

## 📌 Project Overview

PrintShield is a privacy-focused printing solution designed to protect sensitive documents in cybercafés and public printing centres. It aims to reduce the risks of unauthorized document access, personal data leakage and unnecessary file retention on shared computers.

The system combines secure document uploads, encryption, one-time QR-based access, kiosk-based printing, automated file cleanup and verifiable digital receipts to create a more privacy-conscious printing experience.

## ⚠️ Problem Statement

People frequently visit cybercafés to print confidential documents such as Aadhaar cards, bank statements, academic certificates and other personal records.

Traditional printing methods often leave these documents stored on public computers even after printing. This creates potential risks of identity theft, unauthorized access and misuse of sensitive information.

Furthermore, customers have limited visibility into whether their documents have been deleted after printing.

PrintShield addresses this problem by introducing a controlled, temporary and privacy-focused document printing workflow.

## 💡 Proposed Solution

PrintShield provides a printing environment where users can upload documents from their personal devices, receive temporary access credentials and initiate printing through a designated kiosk.

The system records printing and cleanup operations and provides digital receipts that can be verified for integrity.

## ✨ Key Features

- Secure document upload
- AES-256-GCM document encryption
- One-time QR codes and print codes
- Temporary document access
- Secure kiosk-based printing
- Python-based station agent
- Automated temporary file cleanup
- Digital receipt generation
- Cryptographic receipt verification
- Optional blockchain-based receipt verification
- Responsive and user-friendly interface
- Print job status tracking
- Virtual printing using PDF output

## ⚙️ How PrintShield Works

1. The customer uploads a document through the web application.
2. The backend validates and encrypts the uploaded document.
3. A temporary QR code or unique print code is generated.
4. The designated kiosk validates the print code.
5. The station agent retrieves and processes the authorized document.
6. The document is sent to the virtual printing system.
7. Temporary document files are cleaned up.
8. A digital receipt is generated.
9. The receipt integrity can be verified using cryptographic hashing and optional blockchain integration.

## 🏗️ System Architecture

**Customer Web Application**

↓

**Backend API and Document Encryption**

↓

**SQLite Database and Temporary Storage**

↓

**One-Time QR Code Validation**

↓

**Kiosk and Python Station Agent**

↓

**Virtual Printing**

↓

**Automated File Cleanup**

↓

**Digital Receipt and Verification**

## 💻 Technology Stack

| Component | Technology |
|---|---|
| Frontend | HTML, TypeScript, Vite |
| UI/UX Design | CSS, Tailwind CSS |
| Backend | Node.js, Express.js |
| Database | SQLite |
| Encryption | AES-256-GCM |
| QR Code | QR-based temporary access |
| Kiosk System | Python |
| Verification | Cryptographic hashing |
| Blockchain | Optional receipt hash storage |
| Version Control | Git and GitHub |
| IDE | Visual Studio Code |

## 📁 Project Structure

| File / Folder | Description |
|---|---|
| `src/` | Frontend application source code |
| `backend/` | Backend APIs, database and security logic |
| `station_agent/` | Python-based kiosk and printing agent |
| `index.html` | Application entry page |
| `style.css` | Webpage styling |
| `run_station_agent.py` | Station agent launcher |
| `test_full_system_integration.py` | System integration testing |
| `package.json` | Project dependencies and scripts |
| `vite.config.ts` | Vite configuration |
| `tailwind.config.js` | Tailwind CSS configuration |
| `.gitignore` | Excludes sensitive and generated files |
| `README.md` | Project documentation |

## 🚀 Getting Started

### Prerequisites

- Node.js
- npm
- Python
- Git
- Visual Studio Code

### Installation

1. Clone the project repository.
2. Open the project folder in Visual Studio Code.
3. Install the frontend and backend dependencies.
4. Configure the required environment variables locally.
5. Initialize the database.
6. Start the backend server.
7. Launch the frontend development server.
8. Start the Python station agent.
9. Test the complete upload, printing, cleanup and receipt workflow.

Never expose private environment variables or encryption keys in the public repository.

## 🔐 Security and Privacy

PrintShield is designed around the principles of temporary access, minimal document retention and controlled printing.

- Documents are protected through encryption.
- Print access is restricted using temporary credentials.
- Temporary files are cleaned up after processing.
- Sensitive documents are not intended to be stored on a blockchain.
- Receipt hashes can be used to verify record integrity.
- Private database contents and secret keys are excluded from version control.

## ⛓️ Blockchain Integration

The proposed blockchain verification layer is designed to support tamper-evident printing transaction records.

Instead of storing confidential documents on a blockchain, the system can store cryptographic hashes of digital receipts to support integrity verification while minimizing exposure of personal information.

## 🌍 Real-World Applications

- Cybercafés
- Public printing centres
- College libraries
- Educational institutions
- Corporate offices
- Government service centres
- Self-service printing kiosks

## 👥 Team — TEAM BUSTERS

| Team Member | Responsibility |
|---|---|
| Member 1 — Team Leader | Frontend development and system integration |
| Member 2 | Backend development, database and encryption |
| Member 3 | UI/UX designing, kiosk and station agent |
| Member 4 | Blockchain, receipt verification, testing and documentation |

## 🤖 AI and Development Tools

- ChatGPT — Technical guidance, debugging and project planning.
- Google Antigravity — Rapid prototyping and development assistance.
- GitHub — Version control and team collaboration.
- Visual Studio Code — Development and testing.

## 📈 Future Scope

- Physical printer integration
- Cloud-based printing infrastructure
- Dedicated mobile application
- Multi-kiosk management
- Advanced access control
- Multilingual interface
- Enhanced blockchain-based verification
- Automated security monitoring

## ⚠️ Limitations

PrintShield reduces unnecessary document retention but cannot completely prevent a dishonest printing operator from creating unauthorized copies.

Digital receipts provide records of reported printing and cleanup operations, rather than absolute proof that every possible copy has been deleted.

## 📋 Development Status

PrintShield is a hackathon project built around a previously developed prototype. The team is working on integration, functionality improvements, testing and documentation.

Previously developed code is subject to the hackathon's reuse policies. Optional features are considered complete only after successful implementation and testing.

## 🎯 Our Vision

Our vision is to make public printing more secure, transparent and privacy-conscious by giving users greater control over their confidential documents.

---

### PrintShield — Print Smart. Stay Secure.

Developed by TEAM  CTRL BUSTERS.
