-- ============================================================================
-- ARCTOS Seed: OWASP Application Security Verification Standard (ASVS) v4.0.3
-- Source: OWASP ASVS 4.0.3 (October 2021)
-- Structure: Chapters (Level 0) -> Sections (Level 1) -> Key requirements (Level 2)
-- Target Modules: isms
-- ============================================================================

INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, is_active, target_modules)
VALUES (
  'c0000000-0000-0000-0000-0ea5a0000000',
  'OWASP ASVS 4.0.3',
  'OWASP Application Security Verification Standard — 14 chapters of security verification requirements for designing, developing, and testing modern web applications. Three verification levels (L1, L2, L3).',
  'control', 'platform', 'owasp_asvs', '4.0.3', true, '{isms}'
) ON CONFLICT DO NOTHING;

-- >>> [OP-527] German name of catalog "owasp_asvs" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('owasp_asvs', 'OWASP ASVS 4.0.3', 'OWASP Application Security Verification Standard – 14 Kapitel mit Anforderungen zur Sicherheitsverifizierung für Entwurf, Entwicklung und Test moderner Webanwendungen. Drei Verifizierungsstufen (L1, L2, L3).')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

-- ============================================================================
-- V1: Architecture, Design and Threat Modeling
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-0ea5a0000000', 'V1', 'Architecture, Design and Threat Modeling', 'Requirements for a secure development lifecycle including threat modeling, secure architecture, and security design patterns', 0, 100, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V1.1', 'Secure Software Development Lifecycle', 'Requirements for a secure SDLC including threat modeling, secure design reviews, and security testing', 1, 101, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V1.2', 'Authentication Architecture', 'Architectural requirements for authentication including centralized authentication mechanisms', 1, 102, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V1.4', 'Access Control Architecture', 'Architectural requirements for access control including enforcement at trusted service layers', 1, 103, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V1.5', 'Input and Output Architecture', 'Architectural requirements for input validation and output encoding at a trusted service layer', 1, 104, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V1.1.1', 'Verify the use of a secure software development lifecycle', 'A secure SDLC is in use that addresses security in all stages of development (L2)', 2, 105, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V1.1.2', 'Verify the use of threat modeling for every design change', 'Threat modeling is performed for every design change or sprint planning to identify threats and select countermeasures (L2)', 2, 106, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V1.1.5', 'Verify definition of all application components', 'All application components are defined in terms of business and security functions they provide (L2)', 2, 107, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- V2: Authentication
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-0ea5a0000000', 'V2', 'Authentication', 'Requirements for verifying the identity of users, services, or devices accessing the application', 0, 200, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V2.1', 'Password Security', 'Requirements for secure password storage and policies', 1, 201, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V2.2', 'General Authenticator Security', 'Requirements for authenticator agility, resistance to brute force, and default credential detection', 1, 202, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V2.1.1', 'Verify that user-set passwords are at least 12 characters in length', 'User passwords shall be at least 12 characters in length after combining spaces (L1)', 2, 203, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V2.1.7', 'Verify that passwords are checked against a set of breached passwords', 'Passwords submitted during registration are checked against a set of known breached passwords (L1)', 2, 204, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V2.2.1', 'Verify anti-automation controls are effective against credential stuffing', 'Anti-automation controls are effective at mitigating breached credential testing, brute force, and account lockout attacks (L1)', 2, 205, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V2.8.1', 'Verify that time-based OTPs have a defined lifetime', 'Time-based OTPs have a defined lifetime before expiring (L1)', 2, 206, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V2.9.1', 'Verify that cryptographic keys used in verification are stored securely', 'Cryptographic keys used in verification are stored securely and protected from disclosure (L2)', 2, 207, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- V3: Session Management
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-0ea5a0000000', 'V3', 'Session Management', 'Requirements for securely handling user sessions', 0, 300, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V3.1', 'Fundamental Session Management Security', 'Requirements for session token generation and handling', 1, 301, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V3.2', 'Session Binding', 'Requirements for session binding to prevent hijacking', 1, 302, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V3.2.1', 'Verify the application generates a new session token on user authentication', 'A new session token is generated on user authentication to prevent session fixation (L1)', 2, 303, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V3.3.1', 'Verify that logout and expiration invalidate the session token', 'Logout and expiration invalidate the session token such that the back button or downstream relying party cannot resume an authenticated session (L1)', 2, 304, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V3.4.1', 'Verify that cookie-based session tokens have the Secure attribute set', 'Cookie-based session tokens have the Secure attribute set (L1)', 2, 305, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V3.5.1', 'Verify the application allows users to revoke OAuth tokens that form trust relationships', 'The application allows users to revoke OAuth tokens that form trust relationships with linked applications (L2)', 2, 306, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V3.7.1', 'Verify re-authentication before sensitive transactions', 'The application ensures a full, valid login session or requires re-authentication or secondary verification before allowing sensitive transactions or account modifications (L1)', 2, 307, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- V4: Access Control
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-0ea5a0000000', 'V4', 'Access Control', 'Requirements for enforcing access control policies at a trusted service layer', 0, 400, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V4.1', 'General Access Control Design', 'Requirements for general access control design principles', 1, 401, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V4.2', 'Operation Level Access Control', 'Requirements for verifying users have required permissions for actions', 1, 402, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V4.1.1', 'Verify that the application enforces access control rules on a trusted service layer', 'Access control rules are enforced on a trusted service layer and not at the client side (L1)', 2, 403, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V4.1.2', 'Verify that all user and data attributes used by access controls cannot be manipulated', 'All user and data attributes and policy information used by access controls cannot be manipulated by end users (L1)', 2, 404, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V4.1.3', 'Verify that the principle of least privilege exists', 'The principle of least privilege exists — users should only be able to access functions, data files, URLs, controllers, services, and other resources for which they possess specific authorization (L1)', 2, 405, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V4.2.1', 'Verify that sensitive data and APIs are protected against IDOR attacks', 'Sensitive data and APIs are protected against Insecure Direct Object Reference attacks targeting creation, reading, updating and deletion of records (L1)', 2, 406, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V4.3.1', 'Verify administrative interfaces use appropriate multi-factor authentication', 'Administrative interfaces use appropriate multi-factor authentication to prevent unauthorized use (L1)', 2, 407, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- V5: Validation, Sanitization and Encoding
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-0ea5a0000000', 'V5', 'Validation, Sanitization and Encoding', 'Requirements for input validation, output encoding, and parameterized queries', 0, 500, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V5.1', 'Input Validation', 'Requirements for positive input validation and data type enforcement', 1, 501, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V5.2', 'Sanitization and Sandboxing', 'Requirements for sanitizing untrusted HTML input and ensuring safe rendering', 1, 502, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V5.1.1', 'Verify that HTTP parameter pollution attacks are defended against', 'The application has defenses against HTTP parameter pollution attacks particularly if the framework makes no distinction about the source of request parameters (L1)', 2, 503, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V5.2.1', 'Verify that all untrusted HTML input is properly sanitized', 'All untrusted HTML input from WYSIWYG editors or similar is properly sanitized with an HTML sanitizer library or framework feature (L1)', 2, 504, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V5.3.1', 'Verify that output encoding is relevant for the interpreter and context', 'Output encoding is relevant for the interpreter and context required to prevent XSS (L1)', 2, 505, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V5.3.4', 'Verify that data selection or database queries use parameterized queries', 'Data selection or database queries use parameterized queries, ORMs, entity frameworks, or are otherwise protected from SQL injection (L1)', 2, 506, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V5.5.1', 'Verify that serialized objects use integrity checks or encryption', 'Serialized objects use integrity checks or encryption to prevent hostile object creation or data tampering (L1)', 2, 507, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- V6: Stored Cryptography
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-0ea5a0000000', 'V6', 'Stored Cryptography', 'Requirements for ensuring that cryptography is used correctly to protect sensitive data', 0, 600, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V6.1', 'Data Classification', 'Requirements for classifying data so appropriate protections are applied', 1, 601, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V6.2', 'Algorithms', 'Requirements for using approved and current cryptographic algorithms', 1, 602, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V6.1.1', 'Verify that regulated private data is stored encrypted while at rest', 'Regulated private data is stored encrypted while at rest such as PII, sensitive personal information, or data assessed likely to be subject to GDPR (L2)', 2, 603, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V6.2.1', 'Verify that all cryptographic modules fail securely', 'All cryptographic modules fail securely and errors are handled in a way that does not enable oracle padding (L1)', 2, 604, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V6.2.5', 'Verify that known insecure block modes, padding modes, ciphers with small block sizes, and weak hashing algorithms are not used', 'Insecure block modes (ECB), padding modes (PKCS#1 v1.5), ciphers with small block sizes (Triple-DES, Blowfish), and weak hashing algorithms (MD5, SHA1) are not used (L1)', 2, 605, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V6.3.1', 'Verify that all random numbers and strings are generated using a CSPRNG', 'All random numbers, random file names, random GUIDs, and random strings are generated using the cryptographic module approved CSPRNG (L2)', 2, 606, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V6.4.1', 'Verify that a key management solution is in place', 'A secrets management solution such as a key vault is used to securely create, store, control access to, and destroy secrets (L2)', 2, 607, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- V7: Error Handling and Logging
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-0ea5a0000000', 'V7', 'Error Handling and Logging', 'Requirements for secure error handling and sufficient logging for incident detection', 0, 700, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V7.1', 'Log Content', 'Requirements for logging security-relevant events', 1, 701, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V7.2', 'Log Processing', 'Requirements for secure log processing and storage', 1, 702, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V7.1.1', 'Verify the application does not log credentials or payment details', 'The application does not log credentials or payment details and session tokens should only be stored in logs in an irreversible hashed form (L1)', 2, 703, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V7.1.2', 'Verify the application does not log other sensitive data', 'Other data classed as sensitive by local privacy law or the security policy is kept out of the logs (L2)', 2, 704, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V7.2.1', 'Verify that all authentication decisions are logged without sensitive data', 'Every authentication decision is logged with the request metadata needed for security investigations, without storing session tokens or passwords (L2)', 2, 705, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V7.3.1', 'Verify that all logging components appropriately encode data to prevent log injection', 'All logging components appropriately encode data to prevent log injection (L2)', 2, 706, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V7.4.1', 'Verify that a generic error message is shown when an unexpected error occurs', 'A generic message is shown when an unexpected or security-sensitive error occurs, potentially with a unique ID for support (L1)', 2, 707, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- V8: Data Protection
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-0ea5a0000000', 'V8', 'Data Protection', 'Requirements for protecting sensitive data from unauthorized access and disclosure', 0, 800, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V8.1', 'General Data Protection', 'Requirements for general data protection controls', 1, 801, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V8.2', 'Client-side Data Protection', 'Requirements for protecting data on the client side', 1, 802, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V8.1.1', 'Verify the application protects sensitive data from being cached in server components', 'The application protects sensitive data from being cached in server components such as load balancers and application caches (L2)', 2, 803, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V8.1.2', 'Verify that all cached or temporary copies of sensitive data are protected from unauthorized access', 'All cached or temporary copies of sensitive data stored on the server are protected from unauthorized access or purged after the authorized user accesses them (L2)', 2, 804, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V8.2.1', 'Verify the application sets sufficient anti-caching headers', 'The application sets sufficient anti-caching headers so that sensitive data is not cached in modern browsers (L1)', 2, 805, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V8.3.1', 'Verify that sensitive data is sent to the server in the HTTP message body or headers', 'Sensitive data is sent to the server in the HTTP message body or headers and that query string parameters from any HTTP verb do not contain sensitive data (L1)', 2, 806, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V8.3.4', 'Verify that all sensitive data created and processed by the application has been identified', 'All sensitive data created and processed by the application has been identified and there is a policy in place on how to deal with sensitive data (L1)', 2, 807, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- V9: Communication
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-0ea5a0000000', 'V9', 'Communication', 'Requirements for securing communication channels', 0, 900, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V9.1', 'Client Communication Security', 'Requirements for client-to-server communication security using TLS', 1, 901, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V9.2', 'Server Communication Security', 'Requirements for server-to-server communication security', 1, 902, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V9.1.1', 'Verify that TLS is used for all client connectivity', 'TLS is used for all client connectivity and does not fall back to insecure or unencrypted communications (L1)', 2, 903, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V9.1.2', 'Verify using up-to-date TLS testing tools that only strong cipher suites are enabled', 'Only strong cipher suites are enabled with the strongest cipher suites set as preferred using online TLS testing tools (L1)', 2, 904, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V9.1.3', 'Verify that only the latest recommended versions of TLS protocol are enabled', 'Only the latest recommended versions of the TLS protocol are enabled such as TLS 1.2 and TLS 1.3 (L1)', 2, 905, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V9.2.1', 'Verify that connections to and from the server use trusted TLS certificates', 'Connections to and from the server use trusted TLS certificates and the server rejects connections to non-trusted endpoints (L2)', 2, 906, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- V10: Malicious Code
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-0ea5a0000000', 'V10', 'Malicious Code', 'Requirements to ensure code does not contain malicious functionality', 0, 1000, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V10.1', 'Code Integrity', 'Requirements for ensuring application code integrity', 1, 1001, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V10.2', 'Malicious Code Search', 'Requirements for verifying that code does not contain back doors, time bombs, or other malicious code', 1, 1002, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V10.1.1', 'Verify that a code analysis tool is in use', 'A code analysis tool is in use that can detect potentially malicious code such as time functions, unsafe file operations, and suspicious network connections (L3)', 2, 1003, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V10.2.1', 'Verify that the application source code and third-party libraries do not contain back doors', 'The application source code and third-party libraries do not contain unauthorized phone home or data collection capabilities (L2)', 2, 1004, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V10.3.1', 'Verify that if the application has auto-update functionality, updates are obtained over secure channels and digitally signed', 'If the application has a client-side or server-side auto-update feature, updates should be obtained over secure channels and digitally signed (L1)', 2, 1005, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- V11: Business Logic
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-0ea5a0000000', 'V11', 'Business Logic', 'Requirements to ensure business logic flows are sequential, processed in realistic human speed, and not bypassed', 0, 1100, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V11.1', 'Business Logic Security', 'Requirements for securing business logic against abuse and manipulation', 1, 1101, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V11.1.1', 'Verify that the application will only process business logic flows for the same user in sequential step order', 'The application will only process business logic flows for the same user in sequential step order and not skip steps (L1)', 2, 1102, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V11.1.2', 'Verify that the application will only process business logic flows with all steps being processed in realistic human time', 'The application will only process business logic flows with all steps being processed in realistic human time to prevent automated attacks (L1)', 2, 1103, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V11.1.5', 'Verify the application has business logic limits or validation to protect against likely business risks or threats', 'The application has business logic limits or validation to protect against likely business risks or threats identified during threat modeling or similar activities (L1)', 2, 1104, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V11.1.6', 'Verify that the application does not suffer from time-of-check time-of-use (TOCTOU) issues', 'The application does not suffer from TOCTOU issues or other race conditions for sensitive business logic operations (L2)', 2, 1105, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- V12: Files and Resources
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-0ea5a0000000', 'V12', 'Files and Resources', 'Requirements for secure file upload, storage and serving of files from untrusted sources', 0, 1200, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V12.1', 'File Upload', 'Requirements for secure file upload handling', 1, 1201, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V12.3', 'File Execution', 'Requirements to prevent execution of uploaded files', 1, 1202, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V12.1.1', 'Verify that the application will not accept large files that could fill up storage or cause a denial of service', 'The application will not accept large files that could fill up storage or cause a denial of service (L1)', 2, 1203, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V12.1.2', 'Verify that the application checks compressed files against maximum allowed uncompressed size', 'The application checks compressed files against maximum allowed uncompressed size and against maximum number of files before uncompressing (L2)', 2, 1204, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V12.3.1', 'Verify that user-submitted filename metadata is not used directly by system or framework filesystems', 'User-submitted filename metadata is not used directly by system or framework filesystems and that a URL API is used to protect against path traversal (L1)', 2, 1205, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V12.4.1', 'Verify that files obtained from untrusted sources are stored outside the web root', 'Files obtained from untrusted sources are stored outside the web root with limited permissions (L1)', 2, 1206, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- V13: API and Web Service
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-0ea5a0000000', 'V13', 'API and Web Service', 'Requirements for securing APIs and web services including RESTful, GraphQL, SOAP, and WebSocket', 0, 1300, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V13.1', 'Generic Web Service Security', 'Requirements for generic web service security controls', 1, 1301, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V13.2', 'RESTful Web Service', 'Requirements specific to RESTful web services', 1, 1302, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V13.1.1', 'Verify that all application components use the same encodings and parsers to avoid parsing attacks', 'All application components use the same encodings and parsers to avoid parsing attacks that exploit different URI or file parsing behavior (L1)', 2, 1303, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V13.1.3', 'Verify that API URLs do not expose sensitive information', 'API URLs do not expose sensitive information such as API keys, session tokens, etc. (L1)', 2, 1304, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V13.2.1', 'Verify that enabled RESTful HTTP methods are a valid choice for the user or action', 'Enabled RESTful HTTP methods are a valid choice for the user or action such as preventing normal users from using DELETE or PUT on protected API or resources (L1)', 2, 1305, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V13.2.2', 'Verify that JSON schema validation is in place and verified before accepting input', 'JSON schema validation is in place and verified before accepting input (L1)', 2, 1306, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V13.4.1', 'Verify that GraphQL or data layer expression queries use a query allow-list to limit complexity and depth', 'Verify that a query allow list or a combination of depth limiting and amount limiting is used to prevent GraphQL or data layer expression denial of service (L2)', 2, 1307, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- V14: Configuration
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-0ea5a0000000', 'V14', 'Configuration', 'Requirements for secure configuration of the application, frameworks, server, and platform', 0, 1400, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V14.1', 'Build and Deploy', 'Requirements for secure build and deployment pipelines', 1, 1401, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V14.2', 'Dependency', 'Requirements for secure management of application dependencies', 1, 1402, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V14.1.1', 'Verify that the application build and deployment processes are performed in a secure and repeatable way', 'The application build and deployment processes are performed in a secure and repeatable way such as CI/CD automation, automated configuration management, and automated deployment scripts (L2)', 2, 1403, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V14.2.1', 'Verify that all components are up to date', 'All components are up to date preferably using a dependency checker during build or compile time (L1)', 2, 1404, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V14.2.2', 'Verify that all unneeded features, documentation, sample applications and configurations are removed', 'All unneeded features, documentation, sample applications and configurations are removed (L1)', 2, 1405, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V14.3.2', 'Verify that web or application server and application framework debug modes are disabled in production', 'Web or application server and application framework debug modes are disabled in production to eliminate debug features, developer consoles, and unintended security disclosures (L1)', 2, 1406, 'active'),
('c0000000-0000-0000-0000-0ea5a0000000', 'V14.4.1', 'Verify that every HTTP response contains a Content-Type header specifying a safe character set', 'Every HTTP response contains a Content-Type header specifying a safe character set such as UTF-8 or ISO-8859-1 (L1)', 2, 1407, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- >>> [OP-492] translations for "owasp_asvs" — generated from sql/catalog-i18n/owasp_asvs.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('V1', NULL, 'Architektur, Design und Bedrohungsmodellierung', NULL, 'Anforderungen an einen sicheren Entwicklungslebenszyklus mit Bedrohungsmodellierung, sicherer Architektur und Sicherheits-Entwurfsmustern.'),
  ('V1.1', NULL, 'Sicherer Softwareentwicklungslebenszyklus', NULL, 'Anforderungen an einen sicheren SDLC mit Bedrohungsmodellierung, Sicherheitsreviews des Designs und Sicherheitstests.'),
  ('V1.2', NULL, 'Authentifizierungsarchitektur', NULL, 'Architekturanforderungen an die Authentifizierung, etwa zentralisierte Authentifizierungsmechanismen.'),
  ('V1.4', NULL, 'Architektur der Zugriffskontrolle', NULL, 'Architekturanforderungen an die Zugriffskontrolle, insbesondere ihre Durchsetzung auf vertrauenswürdigen Serviceschichten.'),
  ('V1.5', NULL, 'Ein- und Ausgabearchitektur', NULL, 'Architekturanforderungen an Eingabevalidierung und Ausgabekodierung auf einer vertrauenswürdigen Serviceschicht.'),
  ('V1.1.1', NULL, 'Einsatz eines sicheren Softwareentwicklungslebenszyklus', NULL, 'Es wird ein sicherer SDLC angewendet, der Sicherheit in allen Entwicklungsphasen berücksichtigt (L2).'),
  ('V1.1.2', NULL, 'Bedrohungsmodellierung bei jeder Designänderung', NULL, 'Bei jeder Designänderung oder Sprintplanung wird eine Bedrohungsmodellierung durchgeführt, um Bedrohungen zu erkennen und Gegenmaßnahmen auszuwählen (L2).'),
  ('V1.1.5', NULL, 'Definition aller Anwendungskomponenten', NULL, 'Alle Anwendungskomponenten sind hinsichtlich der fachlichen und sicherheitsbezogenen Funktionen beschrieben, die sie bereitstellen (L2).'),
  ('V2', NULL, 'Authentifizierung', NULL, 'Anforderungen an die Überprüfung der Identität von Benutzern, Diensten oder Geräten, die auf die Anwendung zugreifen.'),
  ('V2.1', NULL, 'Passwortsicherheit', NULL, 'Anforderungen an die sichere Speicherung von Passwörtern und an Passwortrichtlinien.'),
  ('V2.2', NULL, 'Allgemeine Sicherheit von Authentifikatoren', NULL, 'Anforderungen an die Austauschbarkeit von Authentifikatoren, die Widerstandsfähigkeit gegen Brute-Force-Angriffe und die Erkennung von Standard-Anmeldedaten.'),
  ('V2.1.1', NULL, 'Mindestlänge von 12 Zeichen für Benutzerpasswörter', NULL, 'Von Benutzern festgelegte Passwörter umfassen nach dem Zusammenfassen von Leerzeichen mindestens 12 Zeichen (L1).'),
  ('V2.1.7', NULL, 'Abgleich von Passwörtern mit kompromittierten Passwörtern', NULL, 'Bei der Registrierung eingegebene Passwörter werden gegen eine Liste bekannter kompromittierter Passwörter geprüft (L1).'),
  ('V2.2.1', NULL, 'Wirksame Anti-Automatisierungsmaßnahmen gegen Credential Stuffing', NULL, 'Anti-Automatisierungsmaßnahmen wehren das Testen kompromittierter Anmeldedaten, Brute-Force-Angriffe und Angriffe zur Kontosperrung wirksam ab (L1).'),
  ('V2.8.1', NULL, 'Festgelegte Gültigkeitsdauer zeitbasierter OTPs', NULL, 'Zeitbasierte Einmalpasswörter (OTPs) haben eine festgelegte Gültigkeitsdauer, nach der sie verfallen (L1).'),
  ('V2.9.1', NULL, 'Sichere Speicherung kryptografischer Schlüssel für die Verifizierung', NULL, 'Für die Verifizierung genutzte kryptografische Schlüssel werden sicher gespeichert und vor Offenlegung geschützt (L2).'),
  ('V3', NULL, 'Sitzungsverwaltung', NULL, 'Anforderungen an den sicheren Umgang mit Benutzersitzungen.'),
  ('V3.1', NULL, 'Grundlegende Sicherheit der Sitzungsverwaltung', NULL, 'Anforderungen an die Erzeugung und Handhabung von Sitzungstokens.'),
  ('V3.2', NULL, 'Sitzungsbindung', NULL, 'Anforderungen an die Bindung von Sitzungen, um deren Übernahme (Session Hijacking) zu verhindern.'),
  ('V3.2.1', NULL, 'Neues Sitzungstoken bei der Authentifizierung', NULL, 'Bei der Authentifizierung eines Benutzers wird ein neues Sitzungstoken erzeugt, um Session Fixation zu verhindern (L1).'),
  ('V3.3.1', NULL, 'Ungültigkeit des Sitzungstokens nach Abmeldung und Ablauf', NULL, 'Abmeldung und Ablauf machen das Sitzungstoken ungültig, sodass weder die Zurück-Schaltfläche noch eine nachgelagerte vertrauende Partei eine authentifizierte Sitzung fortsetzen kann (L1).'),
  ('V3.4.1', NULL, 'Secure-Attribut für cookiebasierte Sitzungstokens', NULL, 'Bei cookiebasierten Sitzungstokens ist das Secure-Attribut gesetzt (L1).'),
  ('V3.5.1', NULL, 'Widerruf von OAuth-Tokens durch Benutzer', NULL, 'Benutzer können OAuth-Tokens widerrufen, die Vertrauensbeziehungen zu verknüpften Anwendungen begründen (L2).'),
  ('V3.7.1', NULL, 'Erneute Authentifizierung vor sensiblen Transaktionen', NULL, 'Vor sensiblen Transaktionen oder Kontoänderungen stellt die Anwendung eine vollständige, gültige Anmeldesitzung sicher oder verlangt eine erneute Authentifizierung bzw. eine zusätzliche Verifizierung (L1).'),
  ('V4', NULL, 'Zugriffskontrolle', NULL, 'Anforderungen an die Durchsetzung von Zugriffsrichtlinien auf einer vertrauenswürdigen Serviceschicht.'),
  ('V4.1', NULL, 'Allgemeiner Entwurf der Zugriffskontrolle', NULL, 'Anforderungen an allgemeine Entwurfsprinzipien der Zugriffskontrolle.'),
  ('V4.2', NULL, 'Zugriffskontrolle auf Operationsebene', NULL, 'Anforderungen an die Prüfung, ob Benutzer über die für eine Aktion erforderlichen Berechtigungen verfügen.'),
  ('V4.1.1', NULL, 'Durchsetzung von Zugriffsregeln auf einer vertrauenswürdigen Serviceschicht', NULL, 'Zugriffsregeln werden auf einer vertrauenswürdigen Serviceschicht und nicht auf Clientseite durchgesetzt (L1).'),
  ('V4.1.2', NULL, 'Manipulationsschutz für Attribute der Zugriffskontrolle', NULL, 'Benutzer- und Datenattribute sowie Richtlinieninformationen, auf denen die Zugriffskontrolle beruht, können von Endbenutzern nicht verändert werden (L1).'),
  ('V4.1.3', NULL, 'Prinzip der minimalen Rechtevergabe', NULL, 'Das Prinzip der minimalen Rechte wird umgesetzt: Benutzer erhalten nur Zugriff auf Funktionen, Dateien, URLs, Controller, Dienste und sonstige Ressourcen, für die sie ausdrücklich berechtigt sind (L1).'),
  ('V4.2.1', NULL, 'Schutz sensibler Daten und APIs vor IDOR-Angriffen', NULL, 'Sensible Daten und APIs sind gegen Angriffe über unsichere direkte Objektreferenzen (IDOR) geschützt, die auf das Anlegen, Lesen, Ändern oder Löschen von Datensätzen zielen (L1).'),
  ('V4.3.1', NULL, 'Multi-Faktor-Authentifizierung für Administrationsschnittstellen', NULL, 'Administrationsschnittstellen nutzen eine angemessene Multi-Faktor-Authentifizierung, um unbefugte Nutzung zu verhindern (L1).'),
  ('V5', NULL, 'Validierung, Bereinigung und Kodierung', NULL, 'Anforderungen an Eingabevalidierung, Ausgabekodierung und parametrisierte Abfragen.'),
  ('V5.1', NULL, 'Eingabevalidierung', NULL, 'Anforderungen an eine Positivvalidierung von Eingaben und die Durchsetzung von Datentypen.'),
  ('V5.2', NULL, 'Bereinigung und Sandboxing', NULL, 'Anforderungen an die Bereinigung nicht vertrauenswürdiger HTML-Eingaben und eine sichere Darstellung.'),
  ('V5.1.1', NULL, 'Abwehr von HTTP Parameter Pollution', NULL, 'Die Anwendung ist gegen HTTP-Parameter-Pollution-Angriffe geschützt, insbesondere wenn das Framework nicht nach der Herkunft von Anfrageparametern unterscheidet (L1).'),
  ('V5.2.1', NULL, 'Bereinigung nicht vertrauenswürdiger HTML-Eingaben', NULL, 'Nicht vertrauenswürdige HTML-Eingaben, etwa aus WYSIWYG-Editoren, werden mit einer HTML-Sanitizer-Bibliothek oder einer Framework-Funktion zuverlässig bereinigt (L1).'),
  ('V5.3.1', NULL, 'Kontextgerechte Ausgabekodierung', NULL, 'Die Ausgabekodierung ist auf den jeweiligen Interpreter und Kontext abgestimmt, um XSS zu verhindern (L1).'),
  ('V5.3.4', NULL, 'Parametrisierte Datenbankabfragen', NULL, 'Datenabfragen und Datenbankzugriffe verwenden parametrisierte Abfragen, ORMs oder Entity-Frameworks oder sind auf andere Weise gegen SQL-Injection geschützt (L1).'),
  ('V5.5.1', NULL, 'Integritätsschutz oder Verschlüsselung serialisierter Objekte', NULL, 'Serialisierte Objekte sind durch Integritätsprüfungen oder Verschlüsselung geschützt, um das Einschleusen bösartiger Objekte und Datenmanipulation zu verhindern (L1).'),
  ('V6', NULL, 'Kryptografie im Ruhezustand', NULL, 'Anforderungen an den korrekten Einsatz von Kryptografie zum Schutz sensibler Daten.'),
  ('V6.1', NULL, 'Datenklassifizierung', NULL, 'Anforderungen an die Klassifizierung von Daten, damit angemessene Schutzmaßnahmen angewendet werden.'),
  ('V6.2', NULL, 'Algorithmen', NULL, 'Anforderungen an den Einsatz zugelassener und aktueller kryptografischer Algorithmen.'),
  ('V6.1.1', NULL, 'Verschlüsselte Speicherung regulierter personenbezogener Daten', NULL, 'Regulierte private Daten wie personenbezogene Daten, besonders schutzwürdige Informationen oder voraussichtlich der DSGVO unterliegende Daten werden im Ruhezustand verschlüsselt gespeichert (L2).'),
  ('V6.2.1', NULL, 'Sicheres Fehlverhalten kryptografischer Module', NULL, 'Kryptografische Module schlagen sicher fehl, und Fehler werden so behandelt, dass keine Padding-Oracle-Angriffe möglich sind (L1).'),
  ('V6.2.5', NULL, 'Verzicht auf unsichere Blockmodi, Padding-Verfahren, Chiffren und Hashalgorithmen', NULL, 'Unsichere Blockmodi (ECB), Padding-Verfahren (PKCS#1 v1.5), Chiffren mit kleiner Blockgröße (Triple-DES, Blowfish) und schwache Hashalgorithmen (MD5, SHA1) werden nicht verwendet (L1).'),
  ('V6.3.1', NULL, 'Erzeugung von Zufallswerten mit einem CSPRNG', NULL, 'Zufallszahlen, zufällige Dateinamen, GUIDs und Zeichenketten werden mit dem zugelassenen kryptografisch sicheren Zufallszahlengenerator (CSPRNG) des Kryptomoduls erzeugt (L2).'),
  ('V6.4.1', NULL, 'Lösung für das Schlüsselmanagement', NULL, 'Eine Lösung für das Secrets-Management, etwa ein Key Vault, wird genutzt, um Geheimnisse sicher zu erzeugen, zu speichern, den Zugriff darauf zu steuern und sie zu vernichten (L2).'),
  ('V7', NULL, 'Fehlerbehandlung und Protokollierung', NULL, 'Anforderungen an eine sichere Fehlerbehandlung und eine Protokollierung, die zur Erkennung von Sicherheitsvorfällen ausreicht.'),
  ('V7.1', NULL, 'Protokollinhalte', NULL, 'Anforderungen an die Protokollierung sicherheitsrelevanter Ereignisse.'),
  ('V7.2', NULL, 'Protokollverarbeitung', NULL, 'Anforderungen an die sichere Verarbeitung und Speicherung von Protokollen.'),
  ('V7.1.1', NULL, 'Keine Protokollierung von Anmeldedaten oder Zahlungsdaten', NULL, 'Die Anwendung protokolliert weder Anmeldedaten noch Zahlungsdaten; Sitzungstokens erscheinen in Protokollen höchstens in nicht umkehrbar gehashter Form (L1).'),
  ('V7.1.2', NULL, 'Keine Protokollierung sonstiger sensibler Daten', NULL, 'Weitere Daten, die nach örtlichem Datenschutzrecht oder der Sicherheitsrichtlinie als sensibel gelten, gelangen nicht in die Protokolle (L2).'),
  ('V7.2.1', NULL, 'Protokollierung von Authentifizierungsentscheidungen ohne sensible Daten', NULL, 'Jede Authentifizierungsentscheidung wird mit den für Sicherheitsuntersuchungen nötigen Metadaten der Anfrage protokolliert, ohne Sitzungstokens oder Passwörter zu speichern (L2).'),
  ('V7.3.1', NULL, 'Kodierung von Protokolldaten gegen Log Injection', NULL, 'Alle Protokollierungskomponenten kodieren Daten angemessen, um Log Injection zu verhindern (L2).'),
  ('V7.4.1', NULL, 'Generische Fehlermeldung bei unerwarteten Fehlern', NULL, 'Bei unerwarteten oder sicherheitskritischen Fehlern wird eine allgemeine Meldung angezeigt, gegebenenfalls mit einer eindeutigen Kennung für den Support (L1).'),
  ('V8', NULL, 'Datenschutz', NULL, 'Anforderungen an den Schutz sensibler Daten vor unbefugtem Zugriff und Offenlegung.'),
  ('V8.1', NULL, 'Allgemeiner Datenschutz', NULL, 'Anforderungen an allgemeine Maßnahmen zum Schutz von Daten.'),
  ('V8.2', NULL, 'Clientseitiger Datenschutz', NULL, 'Anforderungen an den Schutz von Daten auf der Clientseite.'),
  ('V8.1.1', NULL, 'Schutz sensibler Daten vor Zwischenspeicherung in Serverkomponenten', NULL, 'Die Anwendung verhindert, dass sensible Daten in Serverkomponenten wie Load Balancern oder Anwendungscaches zwischengespeichert werden (L2).'),
  ('V8.1.2', NULL, 'Schutz zwischengespeicherter und temporärer Kopien sensibler Daten', NULL, 'Auf dem Server zwischengespeicherte oder temporäre Kopien sensibler Daten sind vor unbefugtem Zugriff geschützt oder werden nach dem Zugriff des berechtigten Benutzers gelöscht (L2).'),
  ('V8.2.1', NULL, 'Ausreichende Anti-Caching-Header', NULL, 'Die Anwendung setzt ausreichende Anti-Caching-Header, damit moderne Browser keine sensiblen Daten zwischenspeichern (L1).'),
  ('V8.3.1', NULL, 'Übermittlung sensibler Daten im HTTP-Body oder in Headern', NULL, 'Sensible Daten werden im HTTP-Nachrichtenrumpf oder in Headern an den Server übertragen; Query-String-Parameter enthalten bei keiner HTTP-Methode sensible Daten (L1).'),
  ('V8.3.4', NULL, 'Identifikation aller sensiblen Daten der Anwendung', NULL, 'Alle von der Anwendung erzeugten und verarbeiteten sensiblen Daten sind identifiziert, und es gibt eine Richtlinie für den Umgang mit ihnen (L1).'),
  ('V9', NULL, 'Kommunikation', NULL, 'Anforderungen an die Absicherung von Kommunikationskanälen.'),
  ('V9.1', NULL, 'Sicherheit der Client-Kommunikation', NULL, 'Anforderungen an die Absicherung der Kommunikation zwischen Client und Server mittels TLS.'),
  ('V9.2', NULL, 'Sicherheit der Server-Kommunikation', NULL, 'Anforderungen an die Absicherung der Kommunikation zwischen Servern.'),
  ('V9.1.1', NULL, 'TLS für alle Client-Verbindungen', NULL, 'Für alle Client-Verbindungen wird TLS genutzt, ohne Rückfall auf unsichere oder unverschlüsselte Kommunikation (L1).'),
  ('V9.1.2', NULL, 'Ausschließlich starke Cipher Suites', NULL, 'Es sind nur starke Cipher Suites aktiviert, wobei die stärksten bevorzugt werden; geprüft wird dies mit aktuellen TLS-Testwerkzeugen (L1).'),
  ('V9.1.3', NULL, 'Nur aktuell empfohlene TLS-Versionen', NULL, 'Es sind nur die aktuell empfohlenen Versionen des TLS-Protokolls aktiviert, etwa TLS 1.2 und TLS 1.3 (L1).'),
  ('V9.2.1', NULL, 'Vertrauenswürdige TLS-Zertifikate für Serververbindungen', NULL, 'Verbindungen vom und zum Server nutzen vertrauenswürdige TLS-Zertifikate, und der Server lehnt Verbindungen zu nicht vertrauenswürdigen Endpunkten ab (L2).'),
  ('V10', NULL, 'Schadcode', NULL, 'Anforderungen, die sicherstellen, dass der Code keine schädlichen Funktionen enthält.'),
  ('V10.1', NULL, 'Code-Integrität', NULL, 'Anforderungen an die Sicherstellung der Integrität des Anwendungscodes.'),
  ('V10.2', NULL, 'Suche nach Schadcode', NULL, 'Anforderungen an die Prüfung, dass der Code keine Hintertüren, Zeitbomben oder anderen Schadcode enthält.'),
  ('V10.1.1', NULL, 'Einsatz eines Code-Analysewerkzeugs', NULL, 'Ein Code-Analysewerkzeug wird eingesetzt, das potenziell schädlichen Code wie Zeitfunktionen, unsichere Dateioperationen und verdächtige Netzwerkverbindungen erkennt (L3).'),
  ('V10.2.1', NULL, 'Keine Hintertüren in Quellcode und Drittbibliotheken', NULL, 'Quellcode und Drittbibliotheken der Anwendung enthalten keine unautorisierten Funktionen zur Rückmeldung an Dritte (Phone Home) oder zur Datensammlung (L2).'),
  ('V10.3.1', NULL, 'Sichere und signierte automatische Updates', NULL, 'Verfügt die Anwendung client- oder serverseitig über eine automatische Updatefunktion, werden Updates über sichere Kanäle bezogen und sind digital signiert (L1).'),
  ('V11', NULL, 'Geschäftslogik', NULL, 'Anforderungen, die sicherstellen, dass Abläufe der Geschäftslogik in der richtigen Reihenfolge, in realistischer menschlicher Geschwindigkeit und ohne Umgehung verarbeitet werden.'),
  ('V11.1', NULL, 'Sicherheit der Geschäftslogik', NULL, 'Anforderungen an den Schutz der Geschäftslogik vor Missbrauch und Manipulation.'),
  ('V11.1.1', NULL, 'Verarbeitung von Geschäftsabläufen in fester Schrittfolge', NULL, 'Die Anwendung verarbeitet Geschäftsabläufe eines Benutzers nur in der vorgesehenen Schrittfolge, ohne dass Schritte übersprungen werden können (L1).'),
  ('V11.1.2', NULL, 'Verarbeitung von Geschäftsabläufen in realistischer menschlicher Zeit', NULL, 'Die Anwendung verarbeitet Geschäftsabläufe nur, wenn alle Schritte in realistischer menschlicher Zeit erfolgen, um automatisierte Angriffe zu verhindern (L1).'),
  ('V11.1.5', NULL, 'Grenzwerte und Validierungen der Geschäftslogik gegen Geschäftsrisiken', NULL, 'Die Anwendung verfügt über Grenzwerte oder Validierungen in der Geschäftslogik, die vor wahrscheinlichen, etwa in der Bedrohungsmodellierung erkannten Geschäftsrisiken und Bedrohungen schützen (L1).'),
  ('V11.1.6', NULL, 'Keine TOCTOU-Probleme zwischen Prüfung und Verwendung', NULL, 'Sensible Operationen der Geschäftslogik sind frei von TOCTOU-Problemen und anderen Race Conditions (L2).'),
  ('V12', NULL, 'Dateien und Ressourcen', NULL, 'Anforderungen an das sichere Hochladen, Speichern und Ausliefern von Dateien aus nicht vertrauenswürdigen Quellen.'),
  ('V12.1', NULL, 'Datei-Upload', NULL, 'Anforderungen an die sichere Verarbeitung hochgeladener Dateien.'),
  ('V12.3', NULL, 'Dateiausführung', NULL, 'Anforderungen, die die Ausführung hochgeladener Dateien verhindern.'),
  ('V12.1.1', NULL, 'Ablehnung großer Dateien zum Schutz vor Speicherüberlauf und Denial of Service', NULL, 'Die Anwendung nimmt keine großen Dateien an, die den Speicher füllen oder einen Denial of Service auslösen könnten (L1).'),
  ('V12.1.2', NULL, 'Prüfung komprimierter Dateien auf maximale entpackte Größe', NULL, 'Vor dem Entpacken prüft die Anwendung komprimierte Dateien auf die maximal zulässige entpackte Größe und die maximale Anzahl enthaltener Dateien (L2).'),
  ('V12.3.1', NULL, 'Keine direkte Verwendung von Dateinamen-Metadaten der Benutzer im Dateisystem', NULL, 'Vom Benutzer übermittelte Dateinamen-Metadaten werden nicht direkt von System- oder Framework-Dateisystemen verwendet; eine URL-API schützt vor Path Traversal (L1).'),
  ('V12.4.1', NULL, 'Speicherung nicht vertrauenswürdiger Dateien außerhalb des Web-Roots', NULL, 'Dateien aus nicht vertrauenswürdigen Quellen werden außerhalb des Web-Roots mit eingeschränkten Berechtigungen abgelegt (L1).'),
  ('V13', NULL, 'API und Webdienste', NULL, 'Anforderungen an die Absicherung von APIs und Webdiensten, darunter REST, GraphQL, SOAP und WebSocket.'),
  ('V13.1', NULL, 'Allgemeine Sicherheit von Webdiensten', NULL, 'Anforderungen an allgemeine Sicherheitsmaßnahmen für Webdienste.'),
  ('V13.2', NULL, 'RESTful-Webdienste', NULL, 'Spezifische Anforderungen an RESTful-Webdienste.'),
  ('V13.1.1', NULL, 'Einheitliche Kodierungen und Parser gegen Parsing-Angriffe', NULL, 'Alle Anwendungskomponenten verwenden dieselben Kodierungen und Parser, um Angriffe zu vermeiden, die unterschiedliches Verhalten beim Parsen von URIs oder Dateien ausnutzen (L1).'),
  ('V13.1.3', NULL, 'Keine sensiblen Informationen in API-URLs', NULL, 'API-URLs legen keine sensiblen Informationen wie API-Schlüssel oder Sitzungstokens offen (L1).'),
  ('V13.2.1', NULL, 'Zulässige RESTful-HTTP-Methoden je Benutzer und Aktion', NULL, 'Aktivierte RESTful-HTTP-Methoden sind für den jeweiligen Benutzer bzw. die Aktion zulässig; beispielsweise können normale Benutzer DELETE oder PUT nicht auf geschützte APIs oder Ressourcen anwenden (L1).'),
  ('V13.2.2', NULL, 'Validierung mit JSON-Schema vor Annahme der Eingabe', NULL, 'Eingaben werden erst nach erfolgreicher Validierung gegen ein JSON-Schema angenommen (L1).'),
  ('V13.4.1', NULL, 'Allowlist für GraphQL- und Datenschichtabfragen zur Begrenzung von Komplexität und Tiefe', NULL, 'Eine Allowlist für Abfragen oder eine Kombination aus Tiefen- und Mengenbegrenzung verhindert Denial of Service durch GraphQL- oder Datenschicht-Ausdrücke (L2).'),
  ('V14', NULL, 'Konfiguration', NULL, 'Anforderungen an die sichere Konfiguration von Anwendung, Frameworks, Server und Plattform.'),
  ('V14.1', NULL, 'Build und Deployment', NULL, 'Anforderungen an sichere Build- und Deployment-Pipelines.'),
  ('V14.2', NULL, 'Abhängigkeiten', NULL, 'Anforderungen an die sichere Verwaltung von Anwendungsabhängigkeiten.'),
  ('V14.1.1', NULL, 'Sichere und reproduzierbare Build- und Deployment-Prozesse', NULL, 'Build und Deployment der Anwendung erfolgen sicher und reproduzierbar, etwa durch CI/CD-Automatisierung, automatisiertes Konfigurationsmanagement und automatisierte Deployment-Skripte (L2).'),
  ('V14.2.1', NULL, 'Aktualität aller Komponenten', NULL, 'Alle Komponenten sind aktuell; vorzugsweise prüft ein Dependency Checker dies beim Build bzw. beim Kompilieren (L1).'),
  ('V14.2.2', NULL, 'Entfernung nicht benötigter Funktionen, Dokumentation, Beispielanwendungen und Konfigurationen', NULL, 'Nicht benötigte Funktionen, Dokumentation, Beispielanwendungen und Konfigurationen sind entfernt (L1).'),
  ('V14.3.2', NULL, 'Deaktivierte Debug-Modi in der Produktion', NULL, 'Debug-Modi von Web- oder Anwendungsservern und Frameworks sind in der Produktion abgeschaltet, sodass Debug-Funktionen, Entwicklerkonsolen und unbeabsichtigte sicherheitsrelevante Offenlegungen entfallen (L1).'),
  ('V14.4.1', NULL, 'Content-Type-Header mit sicherem Zeichensatz', NULL, 'Jede HTTP-Antwort enthält einen Content-Type-Header mit einem sicheren Zeichensatz wie UTF-8 oder ISO-8859-1 (L1).')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'owasp_asvs'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));
-- <<< [OP-492] end of generated translations
