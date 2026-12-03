CREATE SCHEMA IF NOT EXISTS {};



-- CREATE TABLE IF NOT EXISTS {}.users (
--     id SERIAL PRIMARY KEY,
--     email TEXT UNIQUE NOT NULL,
--     password_hash TEXT NOT NULL,
--     role TEXT NOT NULL,
--     status TEXT NOT NULL DEFAULT 'active',
--     created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
-- );

-- CREATE TABLE IF NOT EXISTS {}.inventory (
--     id SERIAL PRIMARY KEY,
--     name TEXT NOT NULL,
--     sku TEXT NOT NULL DEFAULT '',
--     category TEXT NOT NULL DEFAULT 'ingredients',
--     quantity NUMERIC NOT NULL DEFAULT 0,
--     unit TEXT NOT NULL DEFAULT 'kg',
--     reorder_level NUMERIC NOT NULL DEFAULT 0,
--     unit_cost NUMERIC NOT NULL DEFAULT 0,
--     notes TEXT NOT NULL DEFAULT '',
--     status TEXT NOT NULL DEFAULT 'active',
--     created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
-- );

-- CREATE TABLE IF NOT EXISTS {}.inventory_movement (
--     id SERIAL PRIMARY KEY,
--     inventory_id INTEGER NOT NULL,
--     change_qty NUMERIC NOT NULL,
--     balance_after NUMERIC NOT NULL,
--     reason TEXT NOT NULL DEFAULT '',
--     created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
-- );

CREATE TABLE IF NOT EXISTS {}.branches
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 ),
    branch_name character varying(20) COLLATE pg_catalog."default" NOT NULL,
    branch_code character varying(10) COLLATE pg_catalog."default",
    address text COLLATE pg_catalog."default" NOT NULL,
    is_active boolean DEFAULT true,
    CONSTRAINT branche_pkey PRIMARY KEY (id),
    CONSTRAINT branche_branch_code_key UNIQUE (branch_code)
);
CREATE TABLE IF NOT EXISTS {}.users
(
    id character varying(10) COLLATE pg_catalog."default" NOT NULL,
    email text COLLATE pg_catalog."default" NOT NULL,
    password_hash text COLLATE pg_catalog."default" NOT NULL,
    role text COLLATE pg_catalog."default" NOT NULL,
    status text COLLATE pg_catalog."default" NOT NULL DEFAULT 'active'::text,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    branch_id bigint, 
    CONSTRAINT users_pkey PRIMARY KEY (id),
    CONSTRAINT users_branch_id_fkey FOREIGN KEY (branch_id)
        REFERENCES {}.branches (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION
);

CREATE TABLE IF NOT EXISTS {}.categories
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 ),
    category_name character varying(80) COLLATE pg_catalog."default" NOT NULL DEFAULT '',
    stock_type character varying(20) NOT NULL DEFAULT 'item',
    CONSTRAINT categories_pkey PRIMARY KEY (id)
);


CREATE TABLE IF NOT EXISTS {}.permissions
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 ),
    permission_key character varying(10) COLLATE pg_catalog."default",
    description character varying(20) COLLATE pg_catalog."default",
    CONSTRAINT permissions_pkey PRIMARY KEY (id),
    CONSTRAINT permissions_permission_key_key UNIQUE (permission_key)
);


CREATE TABLE IF NOT EXISTS {}.roles
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 ),
    role_name character varying(10) COLLATE pg_catalog."default",
    description character varying(20) COLLATE pg_catalog."default",
    CONSTRAINT roles_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS {}.units
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 ),
    unit_name character varying(50) COLLATE pg_catalog."default" NOT NULL,
    unit_symbol character varying(20) COLLATE pg_catalog."default" NOT NULL,
    unit_type character varying(30) COLLATE pg_catalog."default" NOT NULL,
    CONSTRAINT units_pkey PRIMARY KEY (id),
    CONSTRAINT units_unit_symbol_key UNIQUE (unit_symbol),
    CONSTRAINT units_unit_type_check CHECK (unit_type::text = ANY (ARRAY['weight'::character varying, 'volume'::character varying, 'count'::character varying, 'other'::character varying]::text[]))
);

CREATE TABLE IF NOT EXISTS {}.expense_categories
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 ),
    category_name character varying(100) COLLATE pg_catalog."default" NOT NULL,
    description text COLLATE pg_catalog."default",
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT expense_categories_pkey PRIMARY KEY (id),
    CONSTRAINT expense_categories_category_name_key UNIQUE (category_name)
);


CREATE TABLE IF NOT EXISTS {}.staff
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 ),
    employee_id character varying(10) COLLATE pg_catalog."default",
    designation character varying(10) COLLATE pg_catalog."default" NOT NULL,
    joining_date date DEFAULT CURRENT_DATE,
    status character varying(10) COLLATE pg_catalog."default" DEFAULT 'active'::character varying,
    CONSTRAINT staff_pkey PRIMARY KEY (id),
    CONSTRAINT staff_employee_id_key UNIQUE (employee_id),
    CONSTRAINT fk_staff_role FOREIGN KEY (employee_id)
        REFERENCES {}.users (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION
);

CREATE TABLE IF NOT EXISTS {}.staff_branches
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 ),
    staff_id character varying COLLATE pg_catalog."default",
    branch_id character varying COLLATE pg_catalog."default",
    role_id bigint,
    CONSTRAINT staff_branches_pkey PRIMARY KEY (id),
    CONSTRAINT staff_branches_branch_id_fkey FOREIGN KEY (branch_id)
        REFERENCES {}.branches (branch_code) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION,
    CONSTRAINT staff_branches_role_id_fkey FOREIGN KEY (role_id)
        REFERENCES {}.roles (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION,
    CONSTRAINT staff_branches_staff_id_fkey FOREIGN KEY (staff_id)
        REFERENCES {}.staff (employee_id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION
);

CREATE TABLE IF NOT EXISTS {}.role_permissions
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 ),
    role_id bigint,
    permission_id bigint,
    CONSTRAINT role_permissions_pkey PRIMARY KEY (id),
    CONSTRAINT role_permissions_permission_id_fkey FOREIGN KEY (permission_id)
        REFERENCES {}.permissions (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION,
    CONSTRAINT role_permissions_role_id_fkey FOREIGN KEY (role_id)
        REFERENCES {}.roles (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION
);


CREATE TABLE IF NOT EXISTS {}.cash_registers
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 ),
    branch_id bigint NOT NULL,
    register_name character varying(100) COLLATE pg_catalog."default" NOT NULL,
    register_code character varying(50) COLLATE pg_catalog."default" NOT NULL,
    description text COLLATE pg_catalog."default",
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT cash_registers_pkey PRIMARY KEY (id),
    CONSTRAINT uq_register_code UNIQUE (branch_id, register_code),
    CONSTRAINT fk_cash_register_branch FOREIGN KEY (branch_id)
        REFERENCES {}.branches (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION
);
CREATE TABLE IF NOT EXISTS {}.cash_sessions
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 ),
    cash_register_id bigint NOT NULL,
    opened_by bigint NOT NULL,
    closed_by bigint,
    opening_balance numeric(12,2) NOT NULL DEFAULT 0,
    expected_closing_balance numeric(12,2),
    actual_closing_balance numeric(12,2),
    cash_difference numeric(12,2),
    status character varying(20) COLLATE pg_catalog."default" NOT NULL DEFAULT 'open'::character varying,
    opened_at timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    closed_at timestamp without time zone,
    closing_notes text COLLATE pg_catalog."default",
    CONSTRAINT cash_sessions_pkey PRIMARY KEY (id),
    CONSTRAINT fk_session_closed_by FOREIGN KEY (closed_by)
        REFERENCES {}.staff (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION,
    CONSTRAINT fk_session_opened_by FOREIGN KEY (opened_by)
        REFERENCES {}.staff (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION,
    CONSTRAINT fk_session_register FOREIGN KEY (cash_register_id)
        REFERENCES {}.cash_registers (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION,
    CONSTRAINT cash_sessions_actual_closing_balance_check CHECK (actual_closing_balance IS NULL OR actual_closing_balance >= 0::numeric),
    CONSTRAINT cash_sessions_expected_closing_balance_check CHECK (expected_closing_balance IS NULL OR expected_closing_balance >= 0::numeric),
    CONSTRAINT cash_sessions_opening_balance_check CHECK (opening_balance >= 0::numeric),
    CONSTRAINT cash_sessions_status_check CHECK (status::text = ANY (ARRAY['open'::character varying, 'closed'::character varying, 'reconciled'::character varying]::text[])),
    CONSTRAINT chk_session_close CHECK (status::text = 'open'::text AND closed_at IS NULL OR (status::text = ANY (ARRAY['closed'::character varying, 'reconciled'::character varying]::text[])) AND closed_at IS NOT NULL)
);
CREATE TABLE IF NOT EXISTS {}.cash_denominations
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 ),
    cash_session_id bigint NOT NULL,
    denomination numeric(8,2) NOT NULL,
    quantity integer NOT NULL DEFAULT 0,
    total_amount numeric(12,2) GENERATED ALWAYS AS ((denomination * (quantity)::numeric)) STORED,
    created_at timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT cash_denominations_pkey PRIMARY KEY (id),
    CONSTRAINT uq_session_denomination UNIQUE (cash_session_id, denomination),
    CONSTRAINT fk_cash_denomination_session FOREIGN KEY (cash_session_id)
        REFERENCES {}.cash_sessions (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION,
    CONSTRAINT cash_denominations_denomination_check CHECK (denomination > 0::numeric),
    CONSTRAINT cash_denominations_quantity_check CHECK (quantity >= 0)
);
CREATE TABLE IF NOT EXISTS {}.products
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 ),
    category_id bigint,
    product_name character varying(20) COLLATE pg_catalog."default",
    description text COLLATE pg_catalog."default",
    is_active boolean,
    CONSTRAINT products_pkey PRIMARY KEY (id),
    CONSTRAINT products_category_id_fkey FOREIGN KEY (category_id)
        REFERENCES {}.categories (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION
);

CREATE TABLE IF NOT EXISTS {}.product_variants
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 ),
    product_id bigint,
    variant_name character varying(10) COLLATE pg_catalog."default",
    price numeric,
    CONSTRAINT product_variants_pkey PRIMARY KEY (id),
    CONSTRAINT product_variants_product_id_fkey FOREIGN KEY (product_id)
        REFERENCES {}.products (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION
);
CREATE TABLE IF NOT EXISTS {}.product_branch_prices
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 ),
    variant_id bigint,
    branch_id bigint,
    price numeric,
    CONSTRAINT product_branch_prices_pkey PRIMARY KEY (id),
    CONSTRAINT product_branch_prices_branch_id_fkey FOREIGN KEY (branch_id)
        REFERENCES {}.branches (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION,
    CONSTRAINT product_branch_prices_variant_id_fkey FOREIGN KEY (variant_id)
        REFERENCES {}.product_variants (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION
);

CREATE TABLE IF NOT EXISTS {}.products_branch_settings
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 ),
    branch_id bigint,
    product_id bigint,
    price integer,
    is_active boolean,
    CONSTRAINT products_branch_settings_pkey PRIMARY KEY (id),
    CONSTRAINT products_branch_settings_branch_id_fkey FOREIGN KEY (branch_id)
        REFERENCES {}.branches (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION,
    CONSTRAINT products_branch_settings_product_id_fkey FOREIGN KEY (product_id)
        REFERENCES {}.products (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION
);

CREATE TABLE IF NOT EXISTS {}.suppliers
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 ),
    supplier_name character varying(200) COLLATE pg_catalog."default" NOT NULL,
    contact_person character varying(150) COLLATE pg_catalog."default" NOT NULL DEFAULT '',
    phone character varying(20) COLLATE pg_catalog."default" NOT NULL DEFAULT '',
    email character varying(255) COLLATE pg_catalog."default" NOT NULL DEFAULT '',
    address text COLLATE pg_catalog."default" NOT NULL DEFAULT '',
    gst_number character varying(20) COLLATE pg_catalog."default" NOT NULL DEFAULT '',
    is_active boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT suppliers_pkey PRIMARY KEY (id)
);
CREATE TABLE IF NOT EXISTS {}.inventory_management
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY,
    name character varying(200) COLLATE pg_catalog."default" NOT NULL,
    sku character varying(100) COLLATE pg_catalog."default" NOT NULL DEFAULT '',
    category character varying(80) COLLATE pg_catalog."default" NOT NULL DEFAULT 'General',
    quantity numeric(12,3) NOT NULL DEFAULT 0,
    unit character varying(30) COLLATE pg_catalog."default" NOT NULL DEFAULT 'pcs',
    reorder_level numeric(12,3) NOT NULL DEFAULT 0,
    unit_cost numeric(12,2) NOT NULL DEFAULT 0,
    prep_minutes integer NOT NULL DEFAULT 0,
    image_url text COLLATE pg_catalog."default" NOT NULL DEFAULT '',
    notes text COLLATE pg_catalog."default" NOT NULL DEFAULT '',
    status character varying(20) COLLATE pg_catalog."default" NOT NULL DEFAULT 'active',
    created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT inventory_management_pkey PRIMARY KEY (id)
);
CREATE TABLE IF NOT EXISTS {}.inventory_movements
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY,
    inventory_id bigint NOT NULL,
    change_qty numeric(12,3) NOT NULL,
    balance_after numeric(12,3) NOT NULL,
    reason text COLLATE pg_catalog."default" NOT NULL DEFAULT '',
    created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT inventory_movements_pkey PRIMARY KEY (id)
);
CREATE TABLE IF NOT EXISTS {}.product_recipes
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 ),
    product_id bigint NOT NULL,
    quantity_required numeric(12,3) NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT product_recipes_pkey PRIMARY KEY (id),
    CONSTRAINT product_recipes_product_id_fkey FOREIGN KEY (product_id)
        REFERENCES {}.products (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION,
    CONSTRAINT product_recipes_quantity_required_check CHECK (quantity_required > 0::numeric)
);
CREATE TABLE IF NOT EXISTS {}.purchase_orders
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 ),
    supplier_id bigint NOT NULL,
    branch_id bigint NOT NULL,
    purchase_number character varying(100) COLLATE pg_catalog."default" NOT NULL,
    purchase_date date NOT NULL DEFAULT CURRENT_DATE,
    expected_delivery_date date,
    subtotal numeric(12,2) NOT NULL DEFAULT 0,
    tax_amount numeric(12,2) NOT NULL DEFAULT 0,
    discount_amount numeric(12,2) NOT NULL DEFAULT 0,
    total_amount numeric(12,2) NOT NULL DEFAULT 0,
    status character varying(30) COLLATE pg_catalog."default" NOT NULL DEFAULT 'draft'::character varying,
    notes text COLLATE pg_catalog."default",
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT purchase_orders_pkey PRIMARY KEY (id),
    CONSTRAINT purchase_orders_branch_id_purchase_number_key UNIQUE (branch_id, purchase_number),
    CONSTRAINT purchase_orders_branch_id_fkey FOREIGN KEY (branch_id)
        REFERENCES {}.branches (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION,
    CONSTRAINT purchase_orders_supplier_id_fkey FOREIGN KEY (supplier_id)
        REFERENCES {}.suppliers (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION,
    CONSTRAINT purchase_orders_status_check CHECK (status::text = ANY (ARRAY['draft'::character varying, 'ordered'::character varying, 'partially_received'::character varying, 'received'::character varying, 'cancelled'::character varying]::text[])),
    CONSTRAINT purchase_orders_subtotal_check CHECK (subtotal >= 0::numeric),
    CONSTRAINT purchase_orders_tax_amount_check CHECK (tax_amount >= 0::numeric),
    CONSTRAINT purchase_orders_discount_amount_check CHECK (discount_amount >= 0::numeric),
    CONSTRAINT purchase_orders_total_amount_check CHECK (total_amount >= 0::numeric)
);
CREATE TABLE IF NOT EXISTS {}.purchase_order_items
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 ),
    purchase_order_id bigint NOT NULL,
    quantity numeric(12,3) NOT NULL,
    received_quantity numeric(12,3) NOT NULL DEFAULT 0,
    unit_cost numeric(12,2) NOT NULL,
    tax_rate numeric(7,4) DEFAULT 0,
    tax_amount numeric(12,2) DEFAULT 0,
    total_amount numeric(12,2) NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT purchase_order_items_pkey PRIMARY KEY (id),
    CONSTRAINT purchase_order_items_purchase_order_id_fkey FOREIGN KEY (purchase_order_id)
        REFERENCES {}.purchase_orders (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION,
    CONSTRAINT purchase_order_items_unit_cost_check CHECK (unit_cost >= 0::numeric),
    CONSTRAINT purchase_order_items_total_amount_check CHECK (total_amount >= 0::numeric),
    CONSTRAINT purchase_order_items_quantity_check CHECK (quantity > 0::numeric),
    CONSTRAINT purchase_order_items_received_quantity_check CHECK (received_quantity >= 0::numeric),
    CONSTRAINT purchase_order_items_check CHECK (received_quantity <= quantity)
);
CREATE TABLE IF NOT EXISTS {}.orders
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 ),
    branch_id bigint NOT NULL,
    staff_id character varying(10) COLLATE pg_catalog."default",
    order_number character varying(50) COLLATE pg_catalog."default" NOT NULL,
    order_type character varying(30) COLLATE pg_catalog."default" NOT NULL,
    order_status character varying(30) COLLATE pg_catalog."default" NOT NULL DEFAULT 'pending'::character varying,
    subtotal numeric(12,2) NOT NULL DEFAULT 0,
    discount_amount numeric(12,2) NOT NULL DEFAULT 0,
    tax_amount numeric(12,2) NOT NULL DEFAULT 0,
    total_amount numeric(12,2) NOT NULL DEFAULT 0,
    payment_status character varying(30) COLLATE pg_catalog."default" NOT NULL DEFAULT 'unpaid'::character varying,
    notes text COLLATE pg_catalog."default",
    customer_name character varying(20) COLLATE pg_catalog."default",
    customer_phone_number bigint,
    customer_email character varying(30) COLLATE pg_catalog."default",
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT orders_pkey PRIMARY KEY (id),
    CONSTRAINT orders_branch_id_order_number_key UNIQUE (branch_id, order_number),
    CONSTRAINT orders_branch_id_fkey FOREIGN KEY (branch_id)
        REFERENCES {}.branches (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION,
    CONSTRAINT orders_staff_id_fkey FOREIGN KEY (staff_id)
        REFERENCES {}.staff (employee_id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION,
    CONSTRAINT orders_order_type_check CHECK (order_type::text = ANY (ARRAY['dine_in'::character varying, 'takeaway'::character varying, 'delivery'::character varying, 'pickup'::character varying]::text[])),
    CONSTRAINT orders_order_status_check CHECK (order_status::text = ANY (ARRAY['pending'::character varying, 'confirmed'::character varying, 'preparing'::character varying, 'ready'::character varying, 'completed'::character varying, 'cancelled'::character varying]::text[])),
    CONSTRAINT orders_payment_status_check CHECK (payment_status::text = ANY (ARRAY['unpaid'::character varying, 'partially_paid'::character varying, 'paid'::character varying, 'partially_refunded'::character varying, 'refunded'::character varying]::text[])),
    CONSTRAINT orders_check CHECK (subtotal >= 0::numeric AND discount_amount >= 0::numeric AND tax_amount >= 0::numeric AND total_amount >= 0::numeric)
);
CREATE TABLE IF NOT EXISTS {}.order_items
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 ),
    order_id bigint NOT NULL,
    product_id bigint,
    variant_id bigint,
    quantity numeric(12,3) NOT NULL,
    unit_price numeric(12,2) NOT NULL,
    discount_amount numeric(12,2) NOT NULL DEFAULT 0,
    tax_amount numeric(12,2) NOT NULL DEFAULT 0,
    total_amount numeric(12,2) NOT NULL,
    notes text COLLATE pg_catalog."default",
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT order_items_pkey PRIMARY KEY (id),
    CONSTRAINT order_items_order_id_fkey FOREIGN KEY (order_id)
        REFERENCES {}.orders (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION,
    CONSTRAINT order_items_product_id_fkey FOREIGN KEY (product_id)
        REFERENCES {}.products (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION,
    CONSTRAINT order_items_variant_id_fkey FOREIGN KEY (variant_id)
        REFERENCES {}.product_variants (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION,
    CONSTRAINT order_items_tax_amount_check CHECK (tax_amount >= 0::numeric),
    CONSTRAINT order_items_total_amount_check CHECK (total_amount >= 0::numeric),
    CONSTRAINT order_items_quantity_check CHECK (quantity > 0::numeric),
    CONSTRAINT order_items_unit_price_check CHECK (unit_price >= 0::numeric),
    CONSTRAINT order_items_discount_amount_check CHECK (discount_amount >= 0::numeric)
);
CREATE TABLE IF NOT EXISTS {}.payments
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 ),
    order_id bigint NOT NULL,
    payment_method character varying(30) COLLATE pg_catalog."default" NOT NULL,
    amount numeric(12,2) NOT NULL,
    transaction_reference character varying(150) COLLATE pg_catalog."default",
    payment_status character varying(30) COLLATE pg_catalog."default" NOT NULL DEFAULT 'pending'::character varying,
    paid_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT payments_pkey PRIMARY KEY (id),
    CONSTRAINT payments_order_id_fkey FOREIGN KEY (order_id)
        REFERENCES {}.orders (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION,
    CONSTRAINT payments_payment_method_check CHECK (payment_method::text = ANY (ARRAY['cash'::character varying, 'upi'::character varying, 'card'::character varying, 'net_banking'::character varying, 'wallet'::character varying, 'other'::character varying]::text[])),
    CONSTRAINT payments_amount_check CHECK (amount > 0::numeric),
    CONSTRAINT payments_payment_status_check CHECK (payment_status::text = ANY (ARRAY['pending'::character varying, 'successful'::character varying, 'failed'::character varying, 'cancelled'::character varying, 'refunded'::character varying]::text[]))
);


CREATE TABLE IF NOT EXISTS {}.refunds
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 ),
    payment_id bigint NOT NULL,
    refund_amount numeric(12,2) NOT NULL,
    reason text COLLATE pg_catalog."default",
    refund_status character varying(30) COLLATE pg_catalog."default" NOT NULL DEFAULT 'pending'::character varying,
    transaction_reference character varying(150) COLLATE pg_catalog."default",
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT refunds_pkey PRIMARY KEY (id),
    CONSTRAINT refunds_payment_id_fkey FOREIGN KEY (payment_id)
        REFERENCES {}.payments (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION,
    CONSTRAINT refunds_refund_amount_check CHECK (refund_amount > 0::numeric),
    CONSTRAINT refunds_refund_status_check CHECK (refund_status::text = ANY (ARRAY['pending'::character varying, 'successful'::character varying, 'failed'::character varying, 'cancelled'::character varying]::text[]))
);




CREATE TABLE IF NOT EXISTS {}.expenses
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 ),
    branch_id bigint NOT NULL,
    category_id bigint NOT NULL,
    staff_id bigint NOT NULL,
    expense_number character varying(50) COLLATE pg_catalog."default" NOT NULL,
    description text COLLATE pg_catalog."default",
    amount numeric(12,2) NOT NULL,
    payment_method character varying(30) COLLATE pg_catalog."default" NOT NULL,
    expense_date date NOT NULL DEFAULT CURRENT_DATE,
    reference_number character varying(100) COLLATE pg_catalog."default",
    receipt_path text COLLATE pg_catalog."default",
    expense_status character varying(20) COLLATE pg_catalog."default" NOT NULL DEFAULT 'approved'::character varying,
    created_at timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT expenses_pkey PRIMARY KEY (id),
    CONSTRAINT uq_expense_number UNIQUE (branch_id, expense_number),
    CONSTRAINT fk_expense_branch FOREIGN KEY (branch_id)
        REFERENCES {}.branches (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION,
    CONSTRAINT fk_expense_category FOREIGN KEY (category_id)
        REFERENCES {}.expense_categories (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION,
    CONSTRAINT fk_expense_staff FOREIGN KEY (staff_id)
        REFERENCES {}.staff (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION,
    CONSTRAINT expenses_amount_check CHECK (amount > 0::numeric),
    CONSTRAINT expenses_expense_status_check CHECK (expense_status::text = ANY (ARRAY['pending'::character varying, 'approved'::character varying, 'rejected'::character varying, 'cancelled'::character varying]::text[])),
    CONSTRAINT expenses_payment_method_check CHECK (payment_method::text = ANY (ARRAY['cash'::character varying, 'upi'::character varying, 'card'::character varying, 'net_banking'::character varying, 'other'::character varying]::text[]))
);
CREATE TABLE IF NOT EXISTS {}.cash_transactions
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 ),
    cash_session_id bigint NOT NULL,
    staff_id bigint NOT NULL,
    expense_id bigint,
    payment_id bigint,
    transaction_type character varying(30) COLLATE pg_catalog."default" NOT NULL,
    amount numeric(12,2) NOT NULL,
    description text COLLATE pg_catalog."default",
    transaction_reference character varying(100) COLLATE pg_catalog."default",
    created_at timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT cash_transactions_pkey PRIMARY KEY (id),
    CONSTRAINT fk_cash_transaction_expense FOREIGN KEY (expense_id)
        REFERENCES {}.expenses (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION,
    CONSTRAINT fk_cash_transaction_payment FOREIGN KEY (payment_id)
        REFERENCES {}.payments (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION,
    CONSTRAINT fk_cash_transaction_session FOREIGN KEY (cash_session_id)
        REFERENCES {}.cash_sessions (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION,
    CONSTRAINT fk_cash_transaction_staff FOREIGN KEY (staff_id)
        REFERENCES {}.staff (id) MATCH SIMPLE
        ON UPDATE NO ACTION
        ON DELETE NO ACTION,
    CONSTRAINT cash_transactions_amount_check CHECK (amount > 0::numeric),
    CONSTRAINT cash_transactions_transaction_type_check CHECK (transaction_type::text = ANY (ARRAY['sale'::character varying, 'expense'::character varying, 'deposit'::character varying, 'withdrawal'::character varying, 'refund'::character varying, 'adjustment_in'::character varying, 'adjustment_out'::character varying]::text[])),
    CONSTRAINT chk_cash_transaction_source CHECK (transaction_type::text = 'expense'::text AND expense_id IS NOT NULL AND payment_id IS NULL OR (transaction_type::text = ANY (ARRAY['sale'::character varying, 'refund'::character varying]::text[])) AND payment_id IS NOT NULL AND expense_id IS NULL OR (transaction_type::text = ANY (ARRAY['deposit'::character varying, 'withdrawal'::character varying, 'adjustment_in'::character varying, 'adjustment_out'::character varying]::text[])) AND expense_id IS NULL AND payment_id IS NULL)
);
CREATE TABLE IF NOT EXISTS {}.raw_materials
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY,
    name character varying(200) NOT NULL,
    category character varying(80) NOT NULL DEFAULT 'General',
    unit character varying(20) NOT NULL,
    quantity numeric(14,3) NOT NULL DEFAULT 0,
    reorder_level numeric(14,3) NOT NULL DEFAULT 0,
    unit_cost numeric(12,2) NOT NULL DEFAULT 0,
    supplier_name character varying(200) NOT NULL DEFAULT '',
    status character varying(20) NOT NULL DEFAULT 'active',
    created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT raw_materials_pkey PRIMARY KEY (id)
);
ALTER TABLE {}.raw_materials ADD COLUMN IF NOT EXISTS expiry_date date;
CREATE TABLE IF NOT EXISTS {}.purchase_orders
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY,
    po_no character varying(40) NOT NULL DEFAULT '',
    supplier_name character varying(200) NOT NULL DEFAULT '',
    material_id bigint NOT NULL,
    quantity numeric(14,3) NOT NULL,
    unit_cost numeric(12,2) NOT NULL DEFAULT 0,
    status character varying(20) NOT NULL DEFAULT 'pending',
    created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    received_at timestamp with time zone,
    CONSTRAINT purchase_orders_pkey PRIMARY KEY (id)
);
CREATE TABLE IF NOT EXISTS {}.preparation_materials
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY,
    inventory_id bigint NOT NULL,
    material_id bigint NOT NULL,
    quantity numeric(14,3) NOT NULL,
    unit character varying(20) NOT NULL,
    CONSTRAINT preparation_materials_pkey PRIMARY KEY (id),
    CONSTRAINT preparation_materials_item_material_key UNIQUE (inventory_id, material_id)
);
CREATE TABLE IF NOT EXISTS {}.recipe_versions
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY,
    inventory_id bigint NOT NULL,
    created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT recipe_versions_pkey PRIMARY KEY (id)
);
CREATE TABLE IF NOT EXISTS {}.recipe_version_lines
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY,
    version_id bigint NOT NULL,
    material_id bigint NOT NULL,
    material_name character varying(200) NOT NULL DEFAULT '',
    quantity numeric(14,3) NOT NULL,
    unit character varying(20) NOT NULL,
    CONSTRAINT recipe_version_lines_pkey PRIMARY KEY (id)
);
CREATE TABLE IF NOT EXISTS {}.production_records
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY,
    inventory_id bigint NOT NULL,
    quantity numeric(14,3) NOT NULL,
    version_id bigint NOT NULL DEFAULT 0,
    actor character varying(200) NOT NULL DEFAULT '',
    idempotency_key character varying(120) NOT NULL DEFAULT '',
    created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT production_records_pkey PRIMARY KEY (id)
);
CREATE TABLE IF NOT EXISTS {}.raw_material_txns
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY,
    material_id bigint NOT NULL,
    material_name character varying(200) NOT NULL DEFAULT '',
    txn_type character varying(40) NOT NULL,
    quantity numeric(14,3) NOT NULL,
    previous_qty numeric(14,3) NOT NULL,
    balance_after numeric(14,3) NOT NULL,
    reference_type character varying(40) NOT NULL DEFAULT '',
    reference_id character varying(80) NOT NULL DEFAULT '',
    actor character varying(200) NOT NULL DEFAULT '',
    remark character varying(300) NOT NULL DEFAULT '',
    created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT raw_material_txns_pkey PRIMARY KEY (id)
);
CREATE TABLE IF NOT EXISTS {}.stock_adjustments
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY,
    client_id character varying(80) NOT NULL DEFAULT '',
    target_kind character varying(20) NOT NULL,
    target_id bigint NOT NULL,
    target_name character varying(200) NOT NULL DEFAULT '',
    category character varying(80) NOT NULL DEFAULT '',
    unit character varying(20) NOT NULL DEFAULT '',
    adjust_type character varying(20) NOT NULL,
    quantity numeric(14,3) NOT NULL,
    reason character varying(300) NOT NULL DEFAULT '',
    actor character varying(200) NOT NULL DEFAULT '',
    unit_cost numeric(12,2) NOT NULL DEFAULT 0,
    reverted boolean NOT NULL DEFAULT FALSE,
    created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT stock_adjustments_pkey PRIMARY KEY (id)
);
CREATE TABLE IF NOT EXISTS {}.raw_material_purchases
(
    id bigint NOT NULL GENERATED ALWAYS AS IDENTITY,
    material_id bigint NOT NULL,
    quantity numeric(14,3) NOT NULL,
    unit_cost numeric(12,2) NOT NULL DEFAULT 0,
    supplier_name character varying(200) NOT NULL DEFAULT '',
    actor character varying(200) NOT NULL DEFAULT '',
    created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT raw_material_purchases_pkey PRIMARY KEY (id)
);
CREATE TABLE IF NOT EXISTS {}.sale_stock_applies
(
    sale_id character varying(80) NOT NULL,
    payload text NOT NULL,
    created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT sale_stock_applies_pkey PRIMARY KEY (sale_id)
);

-- Attendance. Created with the store so POST /staff/attendance/ensure-schema is not required.
CREATE TABLE IF NOT EXISTS {}.staff_attendance (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    staff_id BIGINT NOT NULL,
    work_date DATE NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'Pending',
    login_time TIMESTAMPTZ,
    logout_time TIMESTAMPTZ,
    permission_hours NUMERIC(8,2) NOT NULL DEFAULT 0,
    hours NUMERIC(8,2) NOT NULL DEFAULT 0,
    loss NUMERIC(12,2) NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT staff_attendance_staff_date_key UNIQUE (staff_id, work_date)
);
ALTER TABLE {}.staff_attendance ADD COLUMN IF NOT EXISTS login_time TIMESTAMPTZ;
ALTER TABLE {}.staff_attendance ADD COLUMN IF NOT EXISTS logout_time TIMESTAMPTZ;
ALTER TABLE {}.staff_attendance ADD COLUMN IF NOT EXISTS permission_hours NUMERIC(8,2) NOT NULL DEFAULT 0;
ALTER TABLE {}.staff_attendance ADD COLUMN IF NOT EXISTS hours NUMERIC(8,2) NOT NULL DEFAULT 0;
ALTER TABLE {}.staff_attendance ADD COLUMN IF NOT EXISTS loss NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE {}.staff_attendance ADD COLUMN IF NOT EXISTS note TEXT NOT NULL DEFAULT '';
ALTER TABLE {}.staff_attendance ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- Employee management. Created with the store so POST /employees/ensure-schema is not required.
CREATE TABLE IF NOT EXISTS {}.emp_departments (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name VARCHAR(80) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT emp_departments_name_key UNIQUE (name)
);
CREATE TABLE IF NOT EXISTS {}.emp_designations (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    department_id BIGINT,
    name VARCHAR(80) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT emp_designations_department_fkey
        FOREIGN KEY (department_id) REFERENCES {}.emp_departments (id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS {}.emp_shifts (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name VARCHAR(80) NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    break_minutes INTEGER NOT NULL DEFAULT 0,
    grace_in_minutes INTEGER NOT NULL DEFAULT 0,
    grace_out_minutes INTEGER NOT NULL DEFAULT 0,
    crosses_midnight BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    notes TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT emp_shifts_name_key UNIQUE (name)
);
CREATE TABLE IF NOT EXISTS {}.emp_shift_breaks (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    shift_id BIGINT NOT NULL,
    label VARCHAR(40) NOT NULL DEFAULT 'Break',
    break_start TIME NOT NULL,
    break_end TIME NOT NULL,
    CONSTRAINT emp_shift_breaks_shift_fkey
        FOREIGN KEY (shift_id) REFERENCES {}.emp_shifts (id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS {}.emp_schedules (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    staff_id BIGINT NOT NULL,
    work_date DATE NOT NULL,
    shift_id BIGINT,
    branch_id BIGINT,
    is_weekly_off BOOLEAN NOT NULL DEFAULT FALSE,
    note TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT emp_schedules_staff_date_key UNIQUE (staff_id, work_date),
    CONSTRAINT emp_schedules_staff_fkey
        FOREIGN KEY (staff_id) REFERENCES {}.staff (id),
    CONSTRAINT emp_schedules_shift_fkey
        FOREIGN KEY (shift_id) REFERENCES {}.emp_shifts (id) ON DELETE SET NULL,
    CONSTRAINT emp_schedules_branch_fkey
        FOREIGN KEY (branch_id) REFERENCES {}.branches (id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS {}.emp_shift_swaps (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    schedule_id BIGINT NOT NULL,
    from_staff_id BIGINT NOT NULL,
    to_staff_id BIGINT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT emp_shift_swaps_status_check
        CHECK (status IN ('pending', 'approved', 'rejected')),
    CONSTRAINT emp_shift_swaps_schedule_fkey
        FOREIGN KEY (schedule_id) REFERENCES {}.emp_schedules (id),
    CONSTRAINT emp_shift_swaps_from_fkey
        FOREIGN KEY (from_staff_id) REFERENCES {}.staff (id),
    CONSTRAINT emp_shift_swaps_to_fkey
        FOREIGN KEY (to_staff_id) REFERENCES {}.staff (id)
);
CREATE TABLE IF NOT EXISTS {}.emp_attendance (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    staff_id BIGINT NOT NULL,
    work_date DATE NOT NULL,
    check_in TIMESTAMPTZ,
    check_out TIMESTAMPTZ,
    status VARCHAR(20) NOT NULL DEFAULT 'present',
    late_minutes INTEGER NOT NULL DEFAULT 0,
    early_minutes INTEGER NOT NULL DEFAULT 0,
    overtime_minutes INTEGER NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT emp_attendance_staff_date_key UNIQUE (staff_id, work_date),
    CONSTRAINT emp_attendance_status_check
        CHECK (status IN ('present', 'absent', 'leave', 'late', 'half_day', 'incomplete', 'on_break')),
    CONSTRAINT emp_attendance_staff_fkey
        FOREIGN KEY (staff_id) REFERENCES {}.staff (id)
);
CREATE TABLE IF NOT EXISTS {}.emp_attendance_breaks (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    attendance_id BIGINT NOT NULL,
    break_start TIMESTAMPTZ NOT NULL,
    break_end TIMESTAMPTZ,
    CONSTRAINT emp_attendance_breaks_attendance_fkey
        FOREIGN KEY (attendance_id) REFERENCES {}.emp_attendance (id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS {}.emp_leave_types (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name VARCHAR(80) NOT NULL,
    days_per_year NUMERIC(6,2) NOT NULL DEFAULT 0,
    is_paid BOOLEAN NOT NULL DEFAULT TRUE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT emp_leave_types_name_key UNIQUE (name)
);
CREATE TABLE IF NOT EXISTS {}.emp_leave_balances (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    staff_id BIGINT NOT NULL,
    leave_type_id BIGINT NOT NULL,
    year INTEGER NOT NULL,
    allocated NUMERIC(6,2) NOT NULL DEFAULT 0,
    used NUMERIC(6,2) NOT NULL DEFAULT 0,
    CONSTRAINT emp_leave_balances_key UNIQUE (staff_id, leave_type_id, year),
    CONSTRAINT emp_leave_balances_staff_fkey
        FOREIGN KEY (staff_id) REFERENCES {}.staff (id),
    CONSTRAINT emp_leave_balances_type_fkey
        FOREIGN KEY (leave_type_id) REFERENCES {}.emp_leave_types (id)
);
CREATE TABLE IF NOT EXISTS {}.emp_leave_requests (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    staff_id BIGINT NOT NULL,
    leave_type_id BIGINT NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    days NUMERIC(6,2) NOT NULL DEFAULT 0,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    reason TEXT NOT NULL DEFAULT '',
    reviewed_by BIGINT,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT emp_leave_requests_status_check
        CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
    CONSTRAINT emp_leave_requests_staff_fkey
        FOREIGN KEY (staff_id) REFERENCES {}.staff (id),
    CONSTRAINT emp_leave_requests_type_fkey
        FOREIGN KEY (leave_type_id) REFERENCES {}.emp_leave_types (id),
    CONSTRAINT emp_leave_requests_reviewer_fkey
        FOREIGN KEY (reviewed_by) REFERENCES {}.staff (id)
);
CREATE TABLE IF NOT EXISTS {}.emp_holidays (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    holiday_date DATE NOT NULL,
    kind VARCHAR(20) NOT NULL DEFAULT 'public',
    branch_id BIGINT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT emp_holidays_kind_check
        CHECK (kind IN ('public', 'festival', 'branch')),
    CONSTRAINT emp_holidays_branch_fkey
        FOREIGN KEY (branch_id) REFERENCES {}.branches (id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS {}.emp_salary_structures (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    staff_id BIGINT NOT NULL,
    effective_from DATE NOT NULL DEFAULT CURRENT_DATE,
    basic NUMERIC(12,2) NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    note TEXT NOT NULL DEFAULT '',
    CONSTRAINT emp_salary_structures_staff_fkey
        FOREIGN KEY (staff_id) REFERENCES {}.staff (id)
);
CREATE TABLE IF NOT EXISTS {}.emp_salary_components (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    structure_id BIGINT NOT NULL,
    name VARCHAR(80) NOT NULL,
    kind VARCHAR(20) NOT NULL,
    amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    is_percent BOOLEAN NOT NULL DEFAULT FALSE,
    CONSTRAINT emp_salary_components_kind_check
        CHECK (kind IN ('earning', 'deduction')),
    CONSTRAINT emp_salary_components_structure_fkey
        FOREIGN KEY (structure_id) REFERENCES {}.emp_salary_structures (id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS {}.emp_advances (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    staff_id BIGINT NOT NULL,
    amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    balance NUMERIC(12,2) NOT NULL DEFAULT 0,
    issued_on DATE NOT NULL DEFAULT CURRENT_DATE,
    note TEXT NOT NULL DEFAULT '',
    status VARCHAR(20) NOT NULL DEFAULT 'open',
    CONSTRAINT emp_advances_status_check CHECK (status IN ('open', 'closed')),
    CONSTRAINT emp_advances_staff_fkey
        FOREIGN KEY (staff_id) REFERENCES {}.staff (id)
);
CREATE TABLE IF NOT EXISTS {}.emp_payslips (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    staff_id BIGINT NOT NULL,
    period_start DATE NOT NULL,
    period_end DATE NOT NULL,
    gross NUMERIC(12,2) NOT NULL DEFAULT 0,
    deductions NUMERIC(12,2) NOT NULL DEFAULT 0,
    advance_recovery NUMERIC(12,2) NOT NULL DEFAULT 0,
    net NUMERIC(12,2) NOT NULL DEFAULT 0,
    status VARCHAR(20) NOT NULL DEFAULT 'draft',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT emp_payslips_status_check CHECK (status IN ('draft', 'approved', 'paid')),
    CONSTRAINT emp_payslips_staff_fkey
        FOREIGN KEY (staff_id) REFERENCES {}.staff (id)
);
CREATE TABLE IF NOT EXISTS {}.emp_payslip_lines (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    payslip_id BIGINT NOT NULL,
    name VARCHAR(80) NOT NULL,
    kind VARCHAR(20) NOT NULL,
    amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    CONSTRAINT emp_payslip_lines_kind_check
        CHECK (kind IN ('earning', 'deduction')),
    CONSTRAINT emp_payslip_lines_payslip_fkey
        FOREIGN KEY (payslip_id) REFERENCES {}.emp_payslips (id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS {}.emp_documents (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    staff_id BIGINT NOT NULL,
    doc_type VARCHAR(40) NOT NULL,
    title VARCHAR(160) NOT NULL,
    file_name VARCHAR(255) NOT NULL DEFAULT '',
    stored_path TEXT NOT NULL DEFAULT '',
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT emp_documents_staff_fkey
        FOREIGN KEY (staff_id) REFERENCES {}.staff (id)
);
CREATE TABLE IF NOT EXISTS {}.emp_status_history (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    staff_id BIGINT NOT NULL,
    status VARCHAR(20) NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT emp_status_history_staff_fkey
        FOREIGN KEY (staff_id) REFERENCES {}.staff (id)
);
CREATE TABLE IF NOT EXISTS {}.emp_shift_history (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    staff_id BIGINT NOT NULL,
    shift_preference VARCHAR(20) NOT NULL DEFAULT 'flexible',
    default_shift_id BIGINT,
    weekly_off VARCHAR(40) NOT NULL DEFAULT '',
    effective_from DATE,
    changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT emp_shift_history_staff_fkey
        FOREIGN KEY (staff_id) REFERENCES {}.staff (id)
);
CREATE TABLE IF NOT EXISTS {}.emp_settings (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    setting_key VARCHAR(80) NOT NULL,
    setting_value TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT emp_settings_key UNIQUE (setting_key)
);
CREATE TABLE IF NOT EXISTS {}.emp_shift_versions (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    shift_id BIGINT NOT NULL,
    version_no INTEGER NOT NULL,
    effective_from DATE NOT NULL,
    effective_to DATE,
    name VARCHAR(80) NOT NULL,
    code VARCHAR(20) NOT NULL DEFAULT '',
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    crosses_midnight BOOLEAN NOT NULL DEFAULT FALSE,
    unpaid_break_minutes INTEGER NOT NULL DEFAULT 0,
    paid_break_minutes INTEGER NOT NULL DEFAULT 0,
    grace_in_minutes INTEGER NOT NULL DEFAULT 0,
    early_in_minutes INTEGER NOT NULL DEFAULT 0,
    late_out_minutes INTEGER NOT NULL DEFAULT 0,
    min_working_minutes INTEGER NOT NULL DEFAULT 0,
    half_day_minutes INTEGER,
    overtime_eligible BOOLEAN NOT NULL DEFAULT FALSE,
    overtime_after_minutes INTEGER NOT NULL DEFAULT 0,
    auto_absent BOOLEAN,
    breaks JSONB NOT NULL DEFAULT '[]',
    note TEXT NOT NULL DEFAULT '',
    changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT emp_shift_versions_shift_fkey
        FOREIGN KEY (shift_id) REFERENCES {}.emp_shifts (id) ON DELETE RESTRICT,
    CONSTRAINT emp_shift_versions_shift_no_key UNIQUE (shift_id, version_no)
);
CREATE TABLE IF NOT EXISTS {}.emp_shift_departments (
    shift_id BIGINT NOT NULL,
    department_id BIGINT NOT NULL,
    PRIMARY KEY (shift_id, department_id),
    CONSTRAINT emp_shift_departments_shift_fkey
        FOREIGN KEY (shift_id) REFERENCES {}.emp_shifts (id) ON DELETE CASCADE,
    CONSTRAINT emp_shift_departments_department_fkey
        FOREIGN KEY (department_id) REFERENCES {}.emp_departments (id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS {}.emp_shift_designations (
    shift_id BIGINT NOT NULL,
    designation_id BIGINT NOT NULL,
    PRIMARY KEY (shift_id, designation_id),
    CONSTRAINT emp_shift_designations_shift_fkey
        FOREIGN KEY (shift_id) REFERENCES {}.emp_shifts (id) ON DELETE CASCADE,
    CONSTRAINT emp_shift_designations_designation_fkey
        FOREIGN KEY (designation_id) REFERENCES {}.emp_designations (id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS {}.emp_shift_events (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    shift_id BIGINT NOT NULL,
    event VARCHAR(40) NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT emp_shift_events_shift_fkey
        FOREIGN KEY (shift_id) REFERENCES {}.emp_shifts (id) ON DELETE RESTRICT
);
CREATE TABLE IF NOT EXISTS {}.emp_roster_changes (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    schedule_id BIGINT,
    staff_id BIGINT NOT NULL,
    work_date DATE NOT NULL,
    old_value TEXT NOT NULL DEFAULT '',
    new_value TEXT NOT NULL DEFAULT '',
    reason TEXT NOT NULL DEFAULT '',
    changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT emp_roster_changes_staff_fkey
        FOREIGN KEY (staff_id) REFERENCES {}.staff (id),
    CONSTRAINT emp_roster_changes_schedule_fkey
        FOREIGN KEY (schedule_id) REFERENCES {}.emp_schedules (id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS {}.emp_attendance_punches (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    staff_id BIGINT NOT NULL,
    work_date DATE NOT NULL,
    event_type VARCHAR(20) NOT NULL,
    punched_at TIMESTAMPTZ NOT NULL,
    source VARCHAR(40) NOT NULL DEFAULT 'manager',
    note TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT emp_attendance_punches_type_check
        CHECK (event_type IN ('in', 'out', 'break_start', 'break_end')),
    CONSTRAINT emp_attendance_punches_staff_fkey
        FOREIGN KEY (staff_id) REFERENCES {}.staff (id)
);
CREATE TABLE IF NOT EXISTS {}.emp_attendance_corrections (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    staff_id BIGINT NOT NULL,
    work_date DATE NOT NULL,
    field_name VARCHAR(40) NOT NULL,
    old_value TEXT NOT NULL DEFAULT '',
    new_value TEXT NOT NULL DEFAULT '',
    reason TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT emp_attendance_corrections_staff_fkey
        FOREIGN KEY (staff_id) REFERENCES {}.staff (id)
);
CREATE TABLE IF NOT EXISTS {}.emp_leave_transactions (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    staff_id BIGINT NOT NULL,
    leave_type_id BIGINT NOT NULL,
    request_id BIGINT,
    year INTEGER NOT NULL,
    kind VARCHAR(20) NOT NULL,
    days NUMERIC(6,2) NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT emp_leave_transactions_kind_check
        CHECK (kind IN ('credit', 'debit', 'reversal')),
    CONSTRAINT emp_leave_transactions_staff_fkey
        FOREIGN KEY (staff_id) REFERENCES {}.staff (id),
    CONSTRAINT emp_leave_transactions_type_fkey
        FOREIGN KEY (leave_type_id) REFERENCES {}.emp_leave_types (id)
);
CREATE TABLE IF NOT EXISTS {}.emp_weekly_off_exceptions (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    staff_id BIGINT NOT NULL,
    work_date DATE NOT NULL,
    is_off BOOLEAN NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    CONSTRAINT emp_weekly_off_exceptions_key UNIQUE (staff_id, work_date),
    CONSTRAINT emp_weekly_off_exceptions_staff_fkey
        FOREIGN KEY (staff_id) REFERENCES {}.staff (id)
);
CREATE TABLE IF NOT EXISTS {}.emp_ot_assignments (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    staff_id BIGINT NOT NULL,
    work_date DATE NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    pay_mode VARCHAR(20) NOT NULL DEFAULT 'hourly',
    hourly_rate NUMERIC(12,2) NOT NULL DEFAULT 0,
    fixed_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT emp_ot_assignments_staff_fkey
        FOREIGN KEY (staff_id) REFERENCES {}.staff (id) ON DELETE CASCADE,
    CONSTRAINT emp_ot_assignments_pay_mode_check
        CHECK (pay_mode IN ('hourly', 'fixed'))
);
CREATE TABLE IF NOT EXISTS {}.emp_day_permissions (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    staff_id BIGINT NOT NULL,
    work_date DATE NOT NULL,
    kind VARCHAR(20) NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    minutes INTEGER NOT NULL DEFAULT 0,
    shift_id BIGINT,
    note TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT emp_day_permissions_staff_fkey
        FOREIGN KEY (staff_id) REFERENCES {}.staff (id) ON DELETE CASCADE,
    CONSTRAINT emp_day_permissions_kind_check
        CHECK (kind IN ('late', 'early', 'window'))
);
CREATE TABLE IF NOT EXISTS {}.emp_role_policies (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    designation_id BIGINT,
    name VARCHAR(80) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    pay_basis VARCHAR(20) NOT NULL DEFAULT 'monthly',
    basic_salary NUMERIC(12,2) NOT NULL DEFAULT 0,
    ot_min_minutes INTEGER NOT NULL DEFAULT 60,
    ot_hourly_rate NUMERIC(12,2) NOT NULL DEFAULT 0,
    ot_multiplier NUMERIC(4,2) NOT NULL DEFAULT 1,
    ot_approval_required BOOLEAN NOT NULL DEFAULT TRUE,
    ot_max_hours_month NUMERIC(8,2) NOT NULL DEFAULT 0,
    late_grace_minutes INTEGER NOT NULL DEFAULT 10,
    late_mark_minutes INTEGER NOT NULL DEFAULT 30,
    late_review_minutes INTEGER NOT NULL DEFAULT 30,
    permission_hours_month NUMERIC(8,2) NOT NULL DEFAULT 2,
    permission_paid BOOLEAN NOT NULL DEFAULT FALSE,
    paid_leaves_year INTEGER NOT NULL DEFAULT 12,
    casual_leaves_year INTEGER NOT NULL DEFAULT 6,
    sick_leaves_year INTEGER NOT NULL DEFAULT 6,
    is_default BOOLEAN NOT NULL DEFAULT TRUE,
    access_permissions TEXT NOT NULL DEFAULT '{}',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT emp_role_policies_name_key UNIQUE (name),
    CONSTRAINT emp_role_policies_pay_basis_check
        CHECK (pay_basis IN ('monthly', 'daily', 'hourly', 'per_shift')),
    CONSTRAINT emp_role_policies_designation_fkey
        FOREIGN KEY (designation_id) REFERENCES {}.emp_designations (id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS {}.emp_payroll_runs (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    period_start DATE NOT NULL,
    period_end DATE NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'draft',
    note TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT emp_payroll_runs_status_check
        CHECK (status IN ('draft', 'approved', 'paid'))
);
CREATE INDEX IF NOT EXISTS emp_schedules_work_date_idx ON {}.emp_schedules (work_date);
CREATE INDEX IF NOT EXISTS emp_attendance_work_date_idx ON {}.emp_attendance (work_date);
CREATE INDEX IF NOT EXISTS emp_leave_requests_dates_idx ON {}.emp_leave_requests (start_date, end_date);
CREATE INDEX IF NOT EXISTS emp_ot_assignments_day_idx ON {}.emp_ot_assignments (work_date, staff_id);
CREATE INDEX IF NOT EXISTS emp_day_permissions_day_idx ON {}.emp_day_permissions (work_date, staff_id);
CREATE UNIQUE INDEX IF NOT EXISTS emp_salary_one_active_idx ON {}.emp_salary_structures (staff_id) WHERE is_active;
ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS full_name TEXT;
ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS phone VARCHAR(20);
ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS date_of_birth DATE;
ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS gender VARCHAR(20);
ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS address TEXT;
ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS department_id BIGINT;
ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS designation_id BIGINT;
ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS shift_preference VARCHAR(20) NOT NULL DEFAULT 'flexible';
ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS default_shift_id BIGINT;
ALTER TABLE {}.staff ALTER COLUMN status TYPE VARCHAR(20);
ALTER TABLE {}.staff ALTER COLUMN designation TYPE VARCHAR(80);
ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS photo_path TEXT;
ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS emergency_name TEXT;
ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS emergency_phone VARCHAR(20);
ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS employment_type VARCHAR(20);
ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS reporting_manager_id BIGINT;
ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS weekly_off VARCHAR(40) NOT NULL DEFAULT '';
ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS shift_effective_from DATE;
ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS exit_date DATE;
ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS staff_code VARCHAR(20);
ALTER TABLE {}.emp_salary_structures ADD COLUMN IF NOT EXISTS pay_basis VARCHAR(20) NOT NULL DEFAULT 'monthly';
ALTER TABLE {}.emp_salary_structures ADD COLUMN IF NOT EXISTS allowances NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE {}.emp_shifts ADD COLUMN IF NOT EXISTS code VARCHAR(20) NOT NULL DEFAULT '';
ALTER TABLE {}.emp_shifts ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '';
ALTER TABLE {}.emp_shifts ADD COLUMN IF NOT EXISTS color VARCHAR(20) NOT NULL DEFAULT '#1d4ed8';
ALTER TABLE {}.emp_shifts ADD COLUMN IF NOT EXISTS early_in_minutes INTEGER NOT NULL DEFAULT 30;
ALTER TABLE {}.emp_shifts ADD COLUMN IF NOT EXISTS late_out_minutes INTEGER NOT NULL DEFAULT 60;
ALTER TABLE {}.emp_shifts ADD COLUMN IF NOT EXISTS min_working_minutes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE {}.emp_shifts ADD COLUMN IF NOT EXISTS half_day_minutes INTEGER;
ALTER TABLE {}.emp_shifts ADD COLUMN IF NOT EXISTS overtime_eligible BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE {}.emp_shifts ADD COLUMN IF NOT EXISTS overtime_after_minutes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE {}.emp_shifts ADD COLUMN IF NOT EXISTS auto_absent BOOLEAN;
ALTER TABLE {}.emp_shifts ADD COLUMN IF NOT EXISTS allow_swaps BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE {}.emp_shifts ADD COLUMN IF NOT EXISTS require_swap_approval BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE {}.emp_shifts ADD COLUMN IF NOT EXISTS min_rest_minutes INTEGER;
ALTER TABLE {}.emp_shifts ADD COLUMN IF NOT EXISTS current_version_id BIGINT;
ALTER TABLE {}.emp_shift_breaks ADD COLUMN IF NOT EXISTS duration_minutes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE {}.emp_shift_breaks ADD COLUMN IF NOT EXISTS is_paid BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE {}.emp_shift_breaks ADD COLUMN IF NOT EXISTS is_mandatory BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE {}.emp_shift_breaks ADD COLUMN IF NOT EXISTS is_flexible BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE {}.emp_shift_breaks ALTER COLUMN break_start DROP NOT NULL;
ALTER TABLE {}.emp_shift_breaks ALTER COLUMN break_end DROP NOT NULL;
ALTER TABLE {}.emp_schedules ADD COLUMN IF NOT EXISTS shift_version_id BIGINT;
ALTER TABLE {}.emp_schedules ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'draft';
ALTER TABLE {}.emp_schedules ADD COLUMN IF NOT EXISTS reason TEXT NOT NULL DEFAULT '';
ALTER TABLE {}.emp_schedules ADD COLUMN IF NOT EXISTS start_override TIME;
ALTER TABLE {}.emp_schedules ADD COLUMN IF NOT EXISTS end_override TIME;
ALTER TABLE {}.emp_schedules ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ;
ALTER TABLE {}.emp_attendance ADD COLUMN IF NOT EXISTS shift_version_id BIGINT;
ALTER TABLE {}.emp_attendance ADD COLUMN IF NOT EXISTS scheduled_shift_id BIGINT;
ALTER TABLE {}.emp_attendance ADD COLUMN IF NOT EXISTS net_minutes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE {}.emp_attendance ADD COLUMN IF NOT EXISTS break_minutes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE {}.emp_attendance ADD COLUMN IF NOT EXISTS locked BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE {}.emp_attendance_breaks ADD COLUMN IF NOT EXISTS is_paid BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE {}.emp_leave_types ADD COLUMN IF NOT EXISTS code VARCHAR(20) NOT NULL DEFAULT '';
ALTER TABLE {}.emp_holidays ADD COLUMN IF NOT EXISTS is_paid BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE {}.emp_holidays ADD COLUMN IF NOT EXISTS notes TEXT NOT NULL DEFAULT '';
ALTER TABLE {}.emp_documents ADD COLUMN IF NOT EXISTS issue_date DATE;
ALTER TABLE {}.emp_documents ADD COLUMN IF NOT EXISTS expiry_date DATE;
ALTER TABLE {}.emp_documents ADD COLUMN IF NOT EXISTS record_status VARCHAR(20) NOT NULL DEFAULT 'active';
ALTER TABLE {}.emp_payslips ADD COLUMN IF NOT EXISTS payroll_run_id BIGINT;
ALTER TABLE {}.emp_payslips ADD COLUMN IF NOT EXISTS explanation TEXT NOT NULL DEFAULT '';
ALTER TABLE {}.emp_advances ADD COLUMN IF NOT EXISTS installment NUMERIC(12,2) NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX IF NOT EXISTS staff_code_key ON {}.staff (staff_code) WHERE staff_code IS NOT NULL AND staff_code <> '';
CREATE UNIQUE INDEX IF NOT EXISTS emp_shifts_code_key ON {}.emp_shifts (upper(code)) WHERE code <> '';
CREATE INDEX IF NOT EXISTS emp_shift_events_shift_idx ON {}.emp_shift_events (shift_id, changed_at);
CREATE INDEX IF NOT EXISTS emp_attendance_punches_day_idx ON {}.emp_attendance_punches (staff_id, work_date);
CREATE INDEX IF NOT EXISTS emp_leave_tx_staff_idx ON {}.emp_leave_transactions (staff_id, year);
ALTER TABLE {}.staff DROP CONSTRAINT IF EXISTS staff_shift_preference_check;
ALTER TABLE {}.staff ADD CONSTRAINT staff_shift_preference_check CHECK (shift_preference IN ('fixed', 'rotational', 'flexible'));
ALTER TABLE {}.staff DROP CONSTRAINT IF EXISTS staff_department_fkey;
ALTER TABLE {}.staff ADD CONSTRAINT staff_department_fkey FOREIGN KEY (department_id) REFERENCES {}.emp_departments (id) ON DELETE SET NULL;
ALTER TABLE {}.staff DROP CONSTRAINT IF EXISTS staff_designation_fkey;
ALTER TABLE {}.staff ADD CONSTRAINT staff_designation_fkey FOREIGN KEY (designation_id) REFERENCES {}.emp_designations (id) ON DELETE SET NULL;
ALTER TABLE {}.staff DROP CONSTRAINT IF EXISTS staff_default_shift_fkey;
ALTER TABLE {}.staff ADD CONSTRAINT staff_default_shift_fkey FOREIGN KEY (default_shift_id) REFERENCES {}.emp_shifts (id) ON DELETE SET NULL;
ALTER TABLE {}.staff DROP CONSTRAINT IF EXISTS staff_manager_fkey;
ALTER TABLE {}.staff ADD CONSTRAINT staff_manager_fkey FOREIGN KEY (reporting_manager_id) REFERENCES {}.staff (id) ON DELETE SET NULL;
ALTER TABLE {}.emp_shifts DROP CONSTRAINT IF EXISTS emp_shifts_current_version_fkey;
ALTER TABLE {}.emp_shifts ADD CONSTRAINT emp_shifts_current_version_fkey FOREIGN KEY (current_version_id) REFERENCES {}.emp_shift_versions (id) ON DELETE SET NULL;
ALTER TABLE {}.emp_schedules DROP CONSTRAINT IF EXISTS emp_schedules_version_fkey;
ALTER TABLE {}.emp_schedules ADD CONSTRAINT emp_schedules_version_fkey FOREIGN KEY (shift_version_id) REFERENCES {}.emp_shift_versions (id) ON DELETE SET NULL;
ALTER TABLE {}.emp_schedules DROP CONSTRAINT IF EXISTS emp_schedules_status_check;
ALTER TABLE {}.emp_schedules ADD CONSTRAINT emp_schedules_status_check CHECK (status IN ('draft', 'published'));
ALTER TABLE {}.emp_attendance DROP CONSTRAINT IF EXISTS emp_attendance_status_check;
ALTER TABLE {}.emp_attendance ADD CONSTRAINT emp_attendance_status_check CHECK (status IN ('present', 'absent', 'leave', 'late', 'half_day', 'incomplete', 'on_break'));
ALTER TABLE {}.emp_attendance DROP CONSTRAINT IF EXISTS emp_attendance_version_fkey;
ALTER TABLE {}.emp_attendance ADD CONSTRAINT emp_attendance_version_fkey FOREIGN KEY (shift_version_id) REFERENCES {}.emp_shift_versions (id) ON DELETE SET NULL;
ALTER TABLE {}.emp_payslips DROP CONSTRAINT IF EXISTS emp_payslips_status_check;
ALTER TABLE {}.emp_payslips ADD CONSTRAINT emp_payslips_status_check CHECK (status IN ('draft', 'approved', 'paid'));
