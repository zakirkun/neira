-- Neira PostgreSQL Initialization Script
-- Creates isolated logical databases for core-social-service and admin-rbac-service

CREATE DATABASE neira_social;
CREATE DATABASE neira_admin;

\connect neira_social
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";
CREATE EXTENSION IF NOT EXISTS "postgis";

\connect neira_admin
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";
