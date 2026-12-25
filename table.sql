-- Run once in the database named by DB_NAME (macyedb).
CREATE TABLE IF NOT EXISTS `macyemacye_sales` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `saleKey` CHAR(64) NOT NULL COMMENT 'SHA-256 of msisdn|imei|onboard_date. Intelligra sends no sale ID',
  `isMock` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = test sale from ?mock=1',
  `agentId` BIGINT UNSIGNED DEFAULT NULL COMMENT 'DDIN_user_id',
  `msisdn` VARCHAR(20) DEFAULT NULL,
  `firstName` VARCHAR(255) DEFAULT NULL,
  `lastName` VARCHAR(255) DEFAULT NULL,
  `nationalId` VARCHAR(50) DEFAULT NULL COMMENT 'bvn. Private: never returned by the API',
  `onboardDate` DATETIME(3) DEFAULT NULL COMMENT 'UTC',
  `downPayment` DECIMAL(18,2) DEFAULT NULL,
  `loanTitle` VARCHAR(255) DEFAULT NULL,
  `loanAmount` DECIMAL(18,2) DEFAULT NULL,
  `deviceName` VARCHAR(255) DEFAULT NULL,
  `imei` VARCHAR(50) DEFAULT NULL,
  `storeName` VARCHAR(255) DEFAULT NULL,
  `storeAddress` VARCHAR(500) DEFAULT NULL,
  `repName` VARCHAR(255) DEFAULT NULL,
  `createdAt` DATETIME NOT NULL,
  `updatedAt` DATETIME NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_macyemacye_sales_key` (`saleKey`, `isMock`),
  KEY `idx_macyemacye_sales_agent` (`agentId`, `isMock`, `onboardDate`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `macyemacye_agents` (
  `agentId` BIGINT UNSIGNED NOT NULL COMMENT 'DDIN ID, from the login token',
  `name` VARCHAR(255) DEFAULT NULL,
  `username` VARCHAR(255) DEFAULT NULL,
  `agentCategory` VARCHAR(100) DEFAULT NULL,
  `lastSignInAt` DATETIME NOT NULL,
  `createdAt` DATETIME NOT NULL,
  `updatedAt` DATETIME NOT NULL,
  PRIMARY KEY (`agentId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Agents who have opened Macye Macye';

CREATE TABLE IF NOT EXISTS `macyemacye_sign_ins` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `agentId` BIGINT UNSIGNED NOT NULL,
  `mode` VARCHAR(20) NOT NULL COMMENT 'typed or signed',
  `createdAt` DATETIME NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_macyemacye_sign_ins_agent` (`agentId`, `createdAt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Sign-in details given to agents. Does not prove Intelligra accepted them';

CREATE TABLE IF NOT EXISTS `macyemacye_sync_runs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `isMock` TINYINT(1) NOT NULL,
  `status` VARCHAR(20) NOT NULL COMMENT 'success or failed',
  `received` INT UNSIGNED NOT NULL DEFAULT 0,
  `errorMessage` VARCHAR(500) DEFAULT NULL,
  `startedAt` DATETIME NOT NULL,
  `finishedAt` DATETIME NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_macyemacye_sync_runs_started` (`startedAt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='One row per sales sync';

CREATE TABLE IF NOT EXISTS `macyemacye_step_logs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `flowId` CHAR(36) DEFAULT NULL COMMENT 'Groups the steps of one sign-in. NULL for sales syncs',
  `agentId` BIGINT UNSIGNED DEFAULT NULL COMMENT 'From the login token. NULL for sales syncs',
  `source` VARCHAR(10) NOT NULL COMMENT 'server or app',
  `step` VARCHAR(50) NOT NULL,
  `status` VARCHAR(10) NOT NULL COMMENT 'ok or failed',
  `detail` JSON DEFAULT NULL,
  `createdAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_macyemacye_step_logs_flow` (`flowId`, `createdAt`),
  KEY `idx_macyemacye_step_logs_agent` (`agentId`, `createdAt`),
  KEY `idx_macyemacye_step_logs_step` (`step`, `createdAt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Every step of the Macye Macye flow. Kept permanently';

-- Own accounts for the Macye Macye admin dashboard. Not DDIN logins.
CREATE TABLE IF NOT EXISTS `macyemacye_dashboard_users` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `username` VARCHAR(100) NOT NULL,
  `name` VARCHAR(255) DEFAULT NULL,
  `email` VARCHAR(255) DEFAULT NULL,
  `role` VARCHAR(20) NOT NULL COMMENT 'admin: everything, and manages users. finance: all data and CSV export. viewer: all data, no export',
  `passwordHash` VARCHAR(255) NOT NULL COMMENT 'scrypt. The password itself is never stored',
  `mustChangePassword` TINYINT(1) NOT NULL DEFAULT 1 COMMENT '1 = temporary password: must be changed at next sign-in',
  `passwordChangedAt` DATETIME NOT NULL COMMENT 'Sign-in tokens issued before this are refused',
  `isActive` TINYINT(1) NOT NULL DEFAULT 1 COMMENT '0 = access removed. Rows are kept for the record',
  `failedLogins` INT UNSIGNED NOT NULL DEFAULT 0,
  `lockedUntil` DATETIME DEFAULT NULL COMMENT 'Set after 5 wrong passwords in a row',
  `lastLoginAt` DATETIME DEFAULT NULL,
  `createdBy` BIGINT UNSIGNED DEFAULT NULL COMMENT 'id of the admin who added this user. NULL = added from the command line',
  `createdAt` DATETIME NOT NULL,
  `updatedAt` DATETIME NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_macyemacye_dashboard_users_username` (`username`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Who may sign in to the Macye Macye admin dashboard';

-- Old percentage rates, kept for the record. Commissions are now fixed amounts per device,
-- set in macyemacye_commission_rules.
CREATE TABLE IF NOT EXISTS `macyemacye_commission_rates` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `agentRate` DECIMAL(5,2) NOT NULL,
  `ddinRate` DECIMAL(5,2) NOT NULL,
  `createdBy` BIGINT UNSIGNED DEFAULT NULL COMMENT 'Dashboard user id. NULL = starting rates',
  `createdAt` DATETIME(3) NOT NULL COMMENT 'UTC',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Commission per device in RWF, changed by admins in the dashboard API. A device follows its
-- latest row whose fromDate is not after the sale. No row, or isActive = 0: no commission.
CREATE TABLE IF NOT EXISTS `macyemacye_commission_rules` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `device` VARCHAR(100) NOT NULL COMMENT 'As in macyemacye_sales.deviceName',
  `fromDate` DATE NOT NULL COMMENT 'Kigali sale date, included',
  `isActive` TINYINT(1) NOT NULL DEFAULT 1,
  `tierLimit` INT UNSIGNED NOT NULL COMMENT 'Units per month at the lower amount',
  `tierMode` VARCHAR(10) NOT NULL DEFAULT 'all' COMMENT 'Above the limit, the higher amount is for: all units of the month, or only the extra ones',
  `volumeGroup` VARCHAR(100) NOT NULL COMMENT 'Devices with the same group are counted together',
  `ddinUpTo` DECIMAL(18,2) NOT NULL COMMENT 'DDIN receives per device, up to the limit',
  `ddinAbove` DECIMAL(18,2) NOT NULL COMMENT 'DDIN receives per device, above the limit',
  `sellerAmount` DECIMAL(18,2) NOT NULL COMMENT 'To whoever sells: agent, champion or TC',
  `championAmount` DECIMAL(18,2) NOT NULL COMMENT 'To the champion, on an agent sale',
  `tcAmount` DECIMAL(18,2) NOT NULL COMMENT 'To the TC, on an agent sale',
  `tcOnChampionSale` DECIMAL(18,2) NOT NULL DEFAULT 0 COMMENT 'To the TC, when their champion sells directly',
  `updatedBy` BIGINT UNSIGNED DEFAULT NULL COMMENT 'Dashboard user id. NULL = starting rule',
  `createdAt` DATETIME NOT NULL,
  `updatedAt` DATETIME NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_macyemacye_commission_rules` (`device`, `fromDate`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Starting rule, for all sale dates. LENIX Pro has none until its split is decided.
INSERT INTO `macyemacye_commission_rules`
  (`device`, `fromDate`, `tierLimit`, `volumeGroup`, `ddinUpTo`, `ddinAbove`, `sellerAmount`, `championAmount`, `tcAmount`, `createdAt`, `updatedAt`)
SELECT 'RIMO Plus', '2000-01-01', 5000, 'RIMO Plus', 23010, 26550, 10000, 3000, 2000, UTC_TIMESTAMP(), UTC_TIMESTAMP()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `macyemacye_commission_rules`);

-- Who each seller is and who gets commission with them. Used from fromDate until the next row.
CREATE TABLE IF NOT EXISTS `macyemacye_seller_teams` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `userId` BIGINT UNSIGNED NOT NULL COMMENT 'DDIN ID of the seller, as in macyemacye_sales.agentId',
  `fromDate` DATE NOT NULL COMMENT 'Kigali date, included',
  `role` VARCHAR(20) NOT NULL COMMENT 'agent, champion or tc',
  `championId` BIGINT UNSIGNED DEFAULT NULL COMMENT 'Agents only. NULL = no champion',
  `tcId` BIGINT UNSIGNED DEFAULT NULL COMMENT 'Agents and champions only',
  `updatedBy` BIGINT UNSIGNED DEFAULT NULL COMMENT 'Dashboard user id',
  `createdAt` DATETIME NOT NULL,
  `updatedAt` DATETIME NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_macyemacye_seller_teams` (`userId`, `fromDate`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `macyemacye_commissions` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `saleId` BIGINT UNSIGNED NOT NULL COMMENT 'macyemacye_sales.id',
  `role` VARCHAR(20) NOT NULL DEFAULT 'seller' COMMENT 'Paid as: seller, champion or tc',
  `agentId` BIGINT UNSIGNED DEFAULT NULL COMMENT 'The person paid',
  `saleTotal` DECIMAL(18,2) NOT NULL COMMENT 'Down payment + loan',
  `agentRate` DECIMAL(5,2) DEFAULT NULL COMMENT 'Old percentage. NULL = fixed amount',
  `ddinRate` DECIMAL(5,2) DEFAULT NULL,
  `agentAmount` DECIMAL(18,2) NOT NULL,
  `ddinAmount` DECIMAL(18,2) NOT NULL COMMENT 'What DDIN keeps from the sale. On the seller row only, 0 on others',
  `status` VARCHAR(20) NOT NULL DEFAULT 'unpaid' COMMENT 'Payment to the agent: unpaid, pending, paid or rejected',
  `note` VARCHAR(255) DEFAULT NULL COMMENT 'Payment reference or reason. The agent sees it',
  `statusBy` BIGINT UNSIGNED DEFAULT NULL COMMENT 'Dashboard user who last changed the status',
  `statusAt` DATETIME DEFAULT NULL,
  `paidAt` DATETIME DEFAULT NULL,
  `createdAt` DATETIME NOT NULL,
  `updatedAt` DATETIME NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_macyemacye_commissions_sale` (`saleId`, `role`),
  KEY `idx_macyemacye_commissions_agent` (`agentId`, `status`),
  KEY `idx_macyemacye_commissions_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='One row per sale and person paid. Status changes are also kept in macyemacye_step_logs';

-- Whether each sale was sent to our third-party APIs. One row per sale and API.
CREATE TABLE IF NOT EXISTS `macyemacye_sale_notifications` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `saleId` BIGINT UNSIGNED NOT NULL COMMENT 'macyemacye_sales.id',
  `target` VARCHAR(50) NOT NULL COMMENT 'Which third-party API',
  `status` VARCHAR(20) NOT NULL DEFAULT 'pending' COMMENT 'pending, sent or failed',
  `attempts` INT UNSIGNED NOT NULL DEFAULT 0,
  `responseCode` SMALLINT UNSIGNED DEFAULT NULL COMMENT 'HTTP status of the last attempt',
  `lastError` VARCHAR(500) DEFAULT NULL COMMENT 'Short text only: no keys or customer details',
  `lastAttemptAt` DATETIME DEFAULT NULL,
  `sentAt` DATETIME DEFAULT NULL,
  `createdAt` DATETIME NOT NULL,
  `updatedAt` DATETIME NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_macyemacye_sale_notifications` (`saleId`, `target`),
  KEY `idx_macyemacye_sale_notifications_status` (`status`, `target`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
