-- v2 P4 — Cashfree options (MASTER §5.2 payments: every online option on/off) and the UPI-direct switch-off rule.
INSERT IGNORE INTO settings (`key`, `value`, `type`, `group_name`, `label`, is_public) VALUES
('pay_opt_upi', '1', 'bool', 'payment', 'Online: UPI (apps + QR)', 0),
('pay_opt_card', '1', 'bool', 'payment', 'Online: debit / credit card', 0),
('pay_opt_netbanking', '1', 'bool', 'payment', 'Online: netbanking', 0),
('pay_opt_wallet', '1', 'bool', 'payment', 'Online: wallets', 0),
('cashfree_api_version', '2025-01-01', 'string', 'payment', 'Cashfree API version', 0),
('upi_direct_keep_after_live', '0', 'bool', 'payment', 'Keep the old UPI (UTR) option after Cashfree is live', 0);
