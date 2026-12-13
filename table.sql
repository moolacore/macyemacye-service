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

-- Commission rates, as a percentage of the sale total (down payment + loan).
-- Rows are never changed: a new row is a new pair of rates, used from its createdAt.
CREATE TABLE IF NOT EXISTS `macyemacye_commission_rates` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `agentRate` DECIMAL(5,2) NOT NULL,
  `ddinRate` DECIMAL(5,2) NOT NULL,
  `createdBy` BIGINT UNSIGNED DEFAULT NULL COMMENT 'Dashboard user id. NULL = starting rates',
  `createdAt` DATETIME(3) NOT NULL COMMENT 'UTC',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Starting rates: 10% in total, shared equally.
INSERT INTO `macyemacye_commission_rates` (`agentRate`, `ddinRate`, `createdAt`)
SELECT 5, 5, UTC_TIMESTAMP(3) FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `macyemacye_commission_rates`);

CREATE TABLE IF NOT EXISTS `macyemacye_commissions` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `saleId` BIGINT UNSIGNED NOT NULL COMMENT 'macyemacye_sales.id',
  `agentId` BIGINT UNSIGNED DEFAULT NULL COMMENT 'Copied from the sale',
  `saleTotal` DECIMAL(18,2) NOT NULL COMMENT 'Down payment + loan',
  `agentRate` DECIMAL(5,2) NOT NULL COMMENT 'Rate in use when the sale was made',
  `ddinRate` DECIMAL(5,2) NOT NULL,
  `agentAmount` DECIMAL(18,2) NOT NULL,
  `ddinAmount` DECIMAL(18,2) NOT NULL,
  `status` VARCHAR(20) NOT NULL DEFAULT 'unpaid' COMMENT 'Payment to the agent: unpaid, pending, paid or rejected',
  `note` VARCHAR(255) DEFAULT NULL COMMENT 'Payment reference or reason. The agent sees it',
  `statusBy` BIGINT UNSIGNED DEFAULT NULL COMMENT 'Dashboard user who last changed the status',
  `statusAt` DATETIME DEFAULT NULL,
  `paidAt` DATETIME DEFAULT NULL,
  `createdAt` DATETIME NOT NULL,
  `updatedAt` DATETIME NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_macyemacye_commissions_sale` (`saleId`),
  KEY `idx_macyemacye_commissions_agent` (`agentId`, `status`),
  KEY `idx_macyemacye_commissions_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='One row per sale. Status changes are also kept in macyemacye_step_logs';
