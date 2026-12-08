export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.17"
  }
  public: {
    Tables: {
      anamnesis_responses: {
        Row: {
          answers: Json
          clinic_id: string
          clinical_date: string
          created_at: string
          created_by: string
          id: string
          module_id: string
          patient_id: string
          request_id: string
          snapshot: Json
          template_id: string | null
        }
        Insert: {
          answers: Json
          clinic_id: string
          clinical_date: string
          created_at?: string
          created_by: string
          id?: string
          module_id: string
          patient_id: string
          request_id: string
          snapshot: Json
          template_id?: string | null
        }
        Update: {
          answers?: Json
          clinic_id?: string
          clinical_date?: string
          created_at?: string
          created_by?: string
          id?: string
          module_id?: string
          patient_id?: string
          request_id?: string
          snapshot?: Json
          template_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "anamnesis_responses_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "anamnesis_responses_patient_fk"
            columns: ["patient_id", "clinic_id", "module_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id", "clinic_id", "module_id"]
          },
          {
            foreignKeyName: "anamnesis_responses_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "anamnesis_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      anamnesis_templates: {
        Row: {
          active: boolean
          clinic_id: string
          created_at: string
          created_by: string | null
          id: string
          module_id: string
          name: string
          questions: Json
          updated_at: string
        }
        Insert: {
          active?: boolean
          clinic_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          module_id: string
          name: string
          questions?: Json
          updated_at?: string
        }
        Update: {
          active?: boolean
          clinic_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          module_id?: string
          name?: string
          questions?: Json
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "anamnesis_templates_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "anamnesis_templates_module_fk"
            columns: ["module_id", "clinic_id"]
            isOneToOne: false
            referencedRelation: "clinic_modules"
            referencedColumns: ["id", "clinic_id"]
          },
          {
            foreignKeyName: "anamnesis_templates_module_id_fkey"
            columns: ["module_id"]
            isOneToOne: false
            referencedRelation: "clinic_modules"
            referencedColumns: ["id"]
          },
        ]
      }
      appointment_events: {
        Row: {
          action: string
          actor: string | null
          appointment_id: string
          clinic_id: string
          created_at: string
          detail: string | null
          id: string
        }
        Insert: {
          action: string
          actor?: string | null
          appointment_id: string
          clinic_id: string
          created_at?: string
          detail?: string | null
          id?: string
        }
        Update: {
          action?: string
          actor?: string | null
          appointment_id?: string
          clinic_id?: string
          created_at?: string
          detail?: string | null
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "appointment_events_appointment_id_fkey"
            columns: ["appointment_id"]
            isOneToOne: false
            referencedRelation: "appointments"
            referencedColumns: ["id"]
          },
        ]
      }
      appointments: {
        Row: {
          allow_overlap: boolean
          arrived_at: string | null
          authorization_item_id: string | null
          cancel_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          clinic_id: string
          created_at: string
          created_by: string | null
          ends_at: string
          id: string
          module_id: string
          notes: string | null
          origin_appointment_id: string | null
          patient_id: string
          professional_id: string
          request_id: string | null
          specialty_id: string | null
          starts_at: string
          status: string
          updated_at: string
        }
        Insert: {
          allow_overlap?: boolean
          arrived_at?: string | null
          authorization_item_id?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          clinic_id: string
          created_at?: string
          created_by?: string | null
          ends_at: string
          id?: string
          module_id: string
          notes?: string | null
          origin_appointment_id?: string | null
          patient_id: string
          professional_id: string
          request_id?: string | null
          specialty_id?: string | null
          starts_at: string
          status?: string
          updated_at?: string
        }
        Update: {
          allow_overlap?: boolean
          arrived_at?: string | null
          authorization_item_id?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          clinic_id?: string
          created_at?: string
          created_by?: string | null
          ends_at?: string
          id?: string
          module_id?: string
          notes?: string | null
          origin_appointment_id?: string | null
          patient_id?: string
          professional_id?: string
          request_id?: string | null
          specialty_id?: string | null
          starts_at?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "appointments_authorization_item_id_fkey"
            columns: ["authorization_item_id"]
            isOneToOne: false
            referencedRelation: "patient_authorization_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appointments_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appointments_module_fkey"
            columns: ["clinic_id", "module_id"]
            isOneToOne: false
            referencedRelation: "clinic_modules"
            referencedColumns: ["clinic_id", "id"]
          },
          {
            foreignKeyName: "appointments_origin_appointment_id_fkey"
            columns: ["origin_appointment_id"]
            isOneToOne: false
            referencedRelation: "appointments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appointments_patient_fkey"
            columns: ["module_id", "patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["module_id", "id"]
          },
          {
            foreignKeyName: "appointments_professional_fkey"
            columns: ["clinic_id", "professional_id"]
            isOneToOne: false
            referencedRelation: "professionals"
            referencedColumns: ["clinic_id", "id"]
          },
          {
            foreignKeyName: "appointments_specialty_id_fkey"
            columns: ["specialty_id"]
            isOneToOne: false
            referencedRelation: "specialties"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_log: {
        Row: {
          action: string
          actor: string | null
          actor_email: string | null
          actor_name: string | null
          changes: Json | null
          clinic_id: string
          created_at: string
          entity: string
          entity_id: string
          id: string
          module_id: string | null
          source_table: string
        }
        Insert: {
          action: string
          actor?: string | null
          actor_email?: string | null
          actor_name?: string | null
          changes?: Json | null
          clinic_id: string
          created_at?: string
          entity: string
          entity_id: string
          id?: string
          module_id?: string | null
          source_table: string
        }
        Update: {
          action?: string
          actor?: string | null
          actor_email?: string | null
          actor_name?: string | null
          changes?: Json | null
          clinic_id?: string
          created_at?: string
          entity?: string
          entity_id?: string
          id?: string
          module_id?: string | null
          source_table?: string
        }
        Relationships: []
      }
      budget_events: {
        Row: {
          action: string
          actor: string | null
          budget_id: string
          clinic_id: string
          created_at: string
          detail: string | null
          id: string
          module_id: string
          status: string | null
          total_cents: number | null
        }
        Insert: {
          action: string
          actor?: string | null
          budget_id: string
          clinic_id: string
          created_at?: string
          detail?: string | null
          id?: string
          module_id: string
          status?: string | null
          total_cents?: number | null
        }
        Update: {
          action?: string
          actor?: string | null
          budget_id?: string
          clinic_id?: string
          created_at?: string
          detail?: string | null
          id?: string
          module_id?: string
          status?: string | null
          total_cents?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "budget_events_budget_id_fkey"
            columns: ["budget_id"]
            isOneToOne: false
            referencedRelation: "budgets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "budget_events_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "budget_events_module_id_fkey"
            columns: ["module_id"]
            isOneToOne: false
            referencedRelation: "clinic_modules"
            referencedColumns: ["id"]
          },
        ]
      }
      budget_installments: {
        Row: {
          amount_cents: number
          budget_id: string
          charge_id: string | null
          clinic_id: string
          created_at: string
          due_date: string
          id: string
          module_id: string
          number: number
        }
        Insert: {
          amount_cents: number
          budget_id: string
          charge_id?: string | null
          clinic_id: string
          created_at?: string
          due_date: string
          id?: string
          module_id: string
          number: number
        }
        Update: {
          amount_cents?: number
          budget_id?: string
          charge_id?: string | null
          clinic_id?: string
          created_at?: string
          due_date?: string
          id?: string
          module_id?: string
          number?: number
        }
        Relationships: [
          {
            foreignKeyName: "budget_installments_budget_id_fkey"
            columns: ["budget_id"]
            isOneToOne: false
            referencedRelation: "budgets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "budget_installments_charge_id_fkey"
            columns: ["charge_id"]
            isOneToOne: true
            referencedRelation: "charges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "budget_installments_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "budget_installments_module_id_fkey"
            columns: ["module_id"]
            isOneToOne: false
            referencedRelation: "clinic_modules"
            referencedColumns: ["id"]
          },
        ]
      }
      budget_items: {
        Row: {
          budget_id: string
          clinic_id: string
          description: string
          id: string
          module_id: string
          position: number
          quantity: number
          subtotal_cents: number
          unit_cents: number
        }
        Insert: {
          budget_id: string
          clinic_id: string
          description: string
          id?: string
          module_id: string
          position: number
          quantity: number
          subtotal_cents: number
          unit_cents: number
        }
        Update: {
          budget_id?: string
          clinic_id?: string
          description?: string
          id?: string
          module_id?: string
          position?: number
          quantity?: number
          subtotal_cents?: number
          unit_cents?: number
        }
        Relationships: [
          {
            foreignKeyName: "budget_items_budget_id_fkey"
            columns: ["budget_id"]
            isOneToOne: false
            referencedRelation: "budgets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "budget_items_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "budget_items_module_id_fkey"
            columns: ["module_id"]
            isOneToOne: false
            referencedRelation: "clinic_modules"
            referencedColumns: ["id"]
          },
        ]
      }
      budget_plans: {
        Row: {
          active: boolean
          clinic_id: string
          created_at: string
          created_by: string | null
          id: string
          module_id: string
          name: string
          notes: string | null
          operator: string | null
          updated_at: string
        }
        Insert: {
          active?: boolean
          clinic_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          module_id: string
          name: string
          notes?: string | null
          operator?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          clinic_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          module_id?: string
          name?: string
          notes?: string | null
          operator?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "budget_plans_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "budget_plans_module_id_fkey"
            columns: ["module_id"]
            isOneToOne: false
            referencedRelation: "clinic_modules"
            referencedColumns: ["id"]
          },
        ]
      }
      budgets: {
        Row: {
          approve_request_id: string | null
          approved_at: string | null
          cancel_reason: string | null
          clinic_id: string
          created_at: string
          created_by: string
          discount_cents: number
          gross_cents: number
          id: string
          module_id: string
          notes: string | null
          number: number
          patient_id: string
          payer: string
          plan_id: string | null
          reject_reason: string | null
          request_id: string | null
          status: string
          total_cents: number
          updated_at: string
          valid_until: string | null
        }
        Insert: {
          approve_request_id?: string | null
          approved_at?: string | null
          cancel_reason?: string | null
          clinic_id: string
          created_at?: string
          created_by: string
          discount_cents?: number
          gross_cents?: number
          id?: string
          module_id: string
          notes?: string | null
          number: number
          patient_id: string
          payer: string
          plan_id?: string | null
          reject_reason?: string | null
          request_id?: string | null
          status?: string
          total_cents?: number
          updated_at?: string
          valid_until?: string | null
        }
        Update: {
          approve_request_id?: string | null
          approved_at?: string | null
          cancel_reason?: string | null
          clinic_id?: string
          created_at?: string
          created_by?: string
          discount_cents?: number
          gross_cents?: number
          id?: string
          module_id?: string
          notes?: string | null
          number?: number
          patient_id?: string
          payer?: string
          plan_id?: string | null
          reject_reason?: string | null
          request_id?: string | null
          status?: string
          total_cents?: number
          updated_at?: string
          valid_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "budgets_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "budgets_module_id_fkey"
            columns: ["module_id"]
            isOneToOne: false
            referencedRelation: "clinic_modules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "budgets_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "budgets_plan_scope_fkey"
            columns: ["plan_id", "module_id"]
            isOneToOne: false
            referencedRelation: "budget_plans"
            referencedColumns: ["id", "module_id"]
          },
        ]
      }
      charge_events: {
        Row: {
          action: string
          actor: string | null
          amount_cents: number | null
          charge_id: string
          clinic_id: string
          created_at: string
          detail: string | null
          id: string
        }
        Insert: {
          action: string
          actor?: string | null
          amount_cents?: number | null
          charge_id: string
          clinic_id: string
          created_at?: string
          detail?: string | null
          id?: string
        }
        Update: {
          action?: string
          actor?: string | null
          amount_cents?: number | null
          charge_id?: string
          clinic_id?: string
          created_at?: string
          detail?: string | null
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "charge_events_charge_fk"
            columns: ["charge_id", "clinic_id"]
            isOneToOne: false
            referencedRelation: "charges"
            referencedColumns: ["id", "clinic_id"]
          },
        ]
      }
      charge_payments: {
        Row: {
          amount_cents: number
          charge_id: string
          clinic_id: string
          created_at: string
          created_by: string | null
          id: string
          method: string
          notes: string | null
          paid_on: string
          request_id: string | null
          request_line_index: number
          source: string
        }
        Insert: {
          amount_cents: number
          charge_id: string
          clinic_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          method: string
          notes?: string | null
          paid_on: string
          request_id?: string | null
          request_line_index?: number
          source?: string
        }
        Update: {
          amount_cents?: number
          charge_id?: string
          clinic_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          method?: string
          notes?: string | null
          paid_on?: string
          request_id?: string | null
          request_line_index?: number
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "charge_payments_charge_fk"
            columns: ["charge_id", "clinic_id"]
            isOneToOne: false
            referencedRelation: "charges"
            referencedColumns: ["id", "clinic_id"]
          },
        ]
      }
      charge_refunds: {
        Row: {
          amount_cents: number
          charge_id: string
          clinic_id: string
          created_at: string
          created_by: string | null
          id: string
          payment_id: string
          reason: string
          refunded_on: string
          request_id: string | null
        }
        Insert: {
          amount_cents: number
          charge_id: string
          clinic_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          payment_id: string
          reason: string
          refunded_on: string
          request_id?: string | null
        }
        Update: {
          amount_cents?: number
          charge_id?: string
          clinic_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          payment_id?: string
          reason?: string
          refunded_on?: string
          request_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "charge_refunds_charge_fk"
            columns: ["charge_id", "clinic_id"]
            isOneToOne: false
            referencedRelation: "charges"
            referencedColumns: ["id", "clinic_id"]
          },
          {
            foreignKeyName: "charge_refunds_payment_fk"
            columns: ["payment_id", "clinic_id"]
            isOneToOne: false
            referencedRelation: "charge_payments"
            referencedColumns: ["id", "clinic_id"]
          },
        ]
      }
      charges: {
        Row: {
          amount_cents: number
          appointment_id: string | null
          authorization_id: string | null
          authorization_item_id: string | null
          cancel_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          clinic_id: string
          created_at: string
          created_by: string | null
          description: string | null
          due_date: string
          id: string
          module_id: string
          origin: string
          patient_id: string
          patient_plan_id: string | null
          payer: string
          plan_billing_status: string
          plan_expected_cents: number
          plan_id: string | null
          plan_invoice_id: string | null
          plan_last_received_on: string | null
          plan_protocol: string | null
          plan_received_cents: number
          plan_requested_on: string | null
          status: string
          updated_at: string
        }
        Insert: {
          amount_cents: number
          appointment_id?: string | null
          authorization_id?: string | null
          authorization_item_id?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          clinic_id: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          due_date: string
          id?: string
          module_id: string
          origin?: string
          patient_id: string
          patient_plan_id?: string | null
          payer?: string
          plan_billing_status?: string
          plan_expected_cents?: number
          plan_id?: string | null
          plan_invoice_id?: string | null
          plan_last_received_on?: string | null
          plan_protocol?: string | null
          plan_received_cents?: number
          plan_requested_on?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          appointment_id?: string | null
          authorization_id?: string | null
          authorization_item_id?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          clinic_id?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          due_date?: string
          id?: string
          module_id?: string
          origin?: string
          patient_id?: string
          patient_plan_id?: string | null
          payer?: string
          plan_billing_status?: string
          plan_expected_cents?: number
          plan_id?: string | null
          plan_invoice_id?: string | null
          plan_last_received_on?: string | null
          plan_protocol?: string | null
          plan_received_cents?: number
          plan_requested_on?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "charges_appointment_coherent"
            columns: ["appointment_id", "clinic_id", "module_id", "patient_id"]
            isOneToOne: false
            referencedRelation: "appointments"
            referencedColumns: ["id", "clinic_id", "module_id", "patient_id"]
          },
          {
            foreignKeyName: "charges_appointment_id_fkey"
            columns: ["appointment_id"]
            isOneToOne: true
            referencedRelation: "appointments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "charges_authorization_id_fkey"
            columns: ["authorization_id"]
            isOneToOne: false
            referencedRelation: "patient_authorizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "charges_authorization_item_id_fkey"
            columns: ["authorization_item_id"]
            isOneToOne: false
            referencedRelation: "patient_authorization_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "charges_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "charges_module_id_fkey"
            columns: ["module_id"]
            isOneToOne: false
            referencedRelation: "clinic_modules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "charges_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "charges_patient_plan_fk"
            columns: ["patient_plan_id", "clinic_id", "module_id", "patient_id"]
            isOneToOne: false
            referencedRelation: "patient_plans"
            referencedColumns: ["id", "clinic_id", "module_id", "patient_id"]
          },
          {
            foreignKeyName: "charges_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "budget_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "charges_plan_invoice_id_fkey"
            columns: ["plan_invoice_id"]
            isOneToOne: false
            referencedRelation: "plan_invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      clinic_access_audit: {
        Row: {
          action: string
          actor_email: string | null
          actor_user_id: string | null
          after: Json | null
          before: Json | null
          clinic_id: string
          created_at: string
          id: string
          target_invite_email: string | null
          target_invite_id: string | null
          target_member_id: string | null
          target_user_email: string | null
        }
        Insert: {
          action: string
          actor_email?: string | null
          actor_user_id?: string | null
          after?: Json | null
          before?: Json | null
          clinic_id: string
          created_at?: string
          id?: string
          target_invite_email?: string | null
          target_invite_id?: string | null
          target_member_id?: string | null
          target_user_email?: string | null
        }
        Update: {
          action?: string
          actor_email?: string | null
          actor_user_id?: string | null
          after?: Json | null
          before?: Json | null
          clinic_id?: string
          created_at?: string
          id?: string
          target_invite_email?: string | null
          target_invite_id?: string | null
          target_member_id?: string | null
          target_user_email?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "clinic_access_audit_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
        ]
      }
      clinic_invite_modules: {
        Row: {
          clinic_id: string
          invite_id: string
          module_id: string
        }
        Insert: {
          clinic_id: string
          invite_id: string
          module_id: string
        }
        Update: {
          clinic_id?: string
          invite_id?: string
          module_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cim_invite_fk"
            columns: ["clinic_id", "invite_id"]
            isOneToOne: false
            referencedRelation: "clinic_invites"
            referencedColumns: ["clinic_id", "id"]
          },
          {
            foreignKeyName: "cim_module_fk"
            columns: ["clinic_id", "module_id"]
            isOneToOne: false
            referencedRelation: "clinic_modules"
            referencedColumns: ["clinic_id", "id"]
          },
        ]
      }
      clinic_invite_permissions: {
        Row: {
          clinic_id: string
          invite_id: string
          permission: Database["public"]["Enums"]["app_permission"]
        }
        Insert: {
          clinic_id: string
          invite_id: string
          permission: Database["public"]["Enums"]["app_permission"]
        }
        Update: {
          clinic_id?: string
          invite_id?: string
          permission?: Database["public"]["Enums"]["app_permission"]
        }
        Relationships: [
          {
            foreignKeyName: "cip_invite_fk"
            columns: ["clinic_id", "invite_id"]
            isOneToOne: false
            referencedRelation: "clinic_invites"
            referencedColumns: ["clinic_id", "id"]
          },
        ]
      }
      clinic_invites: {
        Row: {
          accepted_at: string | null
          accepted_by: string | null
          clinic_id: string
          created_at: string
          email: string
          expires_at: string
          id: string
          invited_by: string
          professional_id: string | null
          revoked_at: string | null
          revoked_by: string | null
          role: string
          token_hash: string
          updated_at: string
        }
        Insert: {
          accepted_at?: string | null
          accepted_by?: string | null
          clinic_id: string
          created_at?: string
          email: string
          expires_at: string
          id?: string
          invited_by: string
          professional_id?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          role: string
          token_hash: string
          updated_at?: string
        }
        Update: {
          accepted_at?: string | null
          accepted_by?: string | null
          clinic_id?: string
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          invited_by?: string
          professional_id?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          role?: string
          token_hash?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "clinic_invites_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "clinic_invites_clinic_professional_fkey"
            columns: ["clinic_id", "professional_id"]
            isOneToOne: false
            referencedRelation: "professionals"
            referencedColumns: ["clinic_id", "id"]
          },
        ]
      }
      clinic_member_modules: {
        Row: {
          clinic_id: string
          created_at: string
          member_id: string
          module_id: string
        }
        Insert: {
          clinic_id: string
          created_at?: string
          member_id: string
          module_id: string
        }
        Update: {
          clinic_id?: string
          created_at?: string
          member_id?: string
          module_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cmm_member_fk"
            columns: ["clinic_id", "member_id"]
            isOneToOne: false
            referencedRelation: "clinic_members"
            referencedColumns: ["clinic_id", "id"]
          },
          {
            foreignKeyName: "cmm_module_fk"
            columns: ["clinic_id", "module_id"]
            isOneToOne: false
            referencedRelation: "clinic_modules"
            referencedColumns: ["clinic_id", "id"]
          },
        ]
      }
      clinic_member_permissions: {
        Row: {
          clinic_id: string
          created_at: string
          member_id: string
          permission: Database["public"]["Enums"]["app_permission"]
        }
        Insert: {
          clinic_id: string
          created_at?: string
          member_id: string
          permission: Database["public"]["Enums"]["app_permission"]
        }
        Update: {
          clinic_id?: string
          created_at?: string
          member_id?: string
          permission?: Database["public"]["Enums"]["app_permission"]
        }
        Relationships: [
          {
            foreignKeyName: "cmp_member_fk"
            columns: ["clinic_id", "member_id"]
            isOneToOne: false
            referencedRelation: "clinic_members"
            referencedColumns: ["clinic_id", "id"]
          },
        ]
      }
      clinic_members: {
        Row: {
          active: boolean
          clinic_id: string
          created_at: string
          id: string
          professional_id: string | null
          role: string
          updated_at: string
          user_id: string
        }
        Insert: {
          active?: boolean
          clinic_id: string
          created_at?: string
          id?: string
          professional_id?: string | null
          role?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          active?: boolean
          clinic_id?: string
          created_at?: string
          id?: string
          professional_id?: string | null
          role?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "clinic_members_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "clinic_members_clinic_id_professional_id_fkey"
            columns: ["clinic_id", "professional_id"]
            isOneToOne: false
            referencedRelation: "professionals"
            referencedColumns: ["clinic_id", "id"]
          },
        ]
      }
      clinic_modules: {
        Row: {
          active: boolean
          clinic_id: string
          color: string
          created_at: string
          id: string
          name: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          clinic_id: string
          color?: string
          created_at?: string
          id?: string
          name: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          clinic_id?: string
          color?: string
          created_at?: string
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "clinic_modules_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
        ]
      }
      clinic_subscriptions: {
        Row: {
          admin_notes: string | null
          benefit_ends_on: string | null
          clinic_id: string
          commercial_status: string
          contracted_modules: number
          coupon_id: string | null
          created_at: string
          id: string
          module_limit: number
          next_due_on: string | null
          plan_id: string
          started_on: string
          trial_ends_on: string | null
          updated_at: string
          user_limit: number
        }
        Insert: {
          admin_notes?: string | null
          benefit_ends_on?: string | null
          clinic_id: string
          commercial_status?: string
          contracted_modules?: number
          coupon_id?: string | null
          created_at?: string
          id?: string
          module_limit: number
          next_due_on?: string | null
          plan_id: string
          started_on?: string
          trial_ends_on?: string | null
          updated_at?: string
          user_limit: number
        }
        Update: {
          admin_notes?: string | null
          benefit_ends_on?: string | null
          clinic_id?: string
          commercial_status?: string
          contracted_modules?: number
          coupon_id?: string | null
          created_at?: string
          id?: string
          module_limit?: number
          next_due_on?: string | null
          plan_id?: string
          started_on?: string
          trial_ends_on?: string | null
          updated_at?: string
          user_limit?: number
        }
        Relationships: [
          {
            foreignKeyName: "clinic_subscriptions_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: true
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "clinic_subscriptions_coupon_id_fkey"
            columns: ["coupon_id"]
            isOneToOne: false
            referencedRelation: "commercial_coupons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "clinic_subscriptions_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "platform_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      clinical_attachments: {
        Row: {
          category: string
          clinic_id: string
          created_at: string
          created_by: string
          display_name: string
          id: string
          mime_type: string
          module_id: string
          patient_id: string
          request_id: string
          size_bytes: number
          status: string
          storage_path: string
        }
        Insert: {
          category: string
          clinic_id: string
          created_at?: string
          created_by: string
          display_name: string
          id?: string
          mime_type: string
          module_id: string
          patient_id: string
          request_id: string
          size_bytes: number
          status?: string
          storage_path: string
        }
        Update: {
          category?: string
          clinic_id?: string
          created_at?: string
          created_by?: string
          display_name?: string
          id?: string
          mime_type?: string
          module_id?: string
          patient_id?: string
          request_id?: string
          size_bytes?: number
          status?: string
          storage_path?: string
        }
        Relationships: [
          {
            foreignKeyName: "clinical_attachments_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "clinical_attachments_patient_fk"
            columns: ["patient_id", "clinic_id", "module_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id", "clinic_id", "module_id"]
          },
        ]
      }
      clinical_note_history: {
        Row: {
          action: string
          actor_id: string
          actor_name: string | null
          clinic_id: string
          created_at: string
          id: string
          module_id: string
          note_id: string
          patient_id: string
          prev_clinical_date: string
          prev_content: string
          prev_title: string | null
        }
        Insert: {
          action: string
          actor_id: string
          actor_name?: string | null
          clinic_id: string
          created_at?: string
          id?: string
          module_id: string
          note_id: string
          patient_id: string
          prev_clinical_date: string
          prev_content: string
          prev_title?: string | null
        }
        Update: {
          action?: string
          actor_id?: string
          actor_name?: string | null
          clinic_id?: string
          created_at?: string
          id?: string
          module_id?: string
          note_id?: string
          patient_id?: string
          prev_clinical_date?: string
          prev_content?: string
          prev_title?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "clinical_note_history_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: false
            referencedRelation: "clinical_notes"
            referencedColumns: ["id"]
          },
        ]
      }
      clinical_note_templates: {
        Row: {
          active: boolean
          body: string
          clinic_id: string
          created_at: string
          created_by: string | null
          id: string
          module_id: string
          name: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          body?: string
          clinic_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          module_id: string
          name: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          body?: string
          clinic_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          module_id?: string
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "clinical_note_templates_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "clinical_note_templates_module_fk"
            columns: ["module_id", "clinic_id"]
            isOneToOne: false
            referencedRelation: "clinic_modules"
            referencedColumns: ["id", "clinic_id"]
          },
          {
            foreignKeyName: "clinical_note_templates_module_id_fkey"
            columns: ["module_id"]
            isOneToOne: false
            referencedRelation: "clinic_modules"
            referencedColumns: ["id"]
          },
        ]
      }
      clinical_notes: {
        Row: {
          appointment_id: string | null
          clinic_id: string
          clinical_date: string
          content: string
          created_at: string
          created_by: string
          deleted_at: string | null
          deleted_by: string | null
          id: string
          kind: string
          module_id: string
          parent_kind: string | null
          parent_note_id: string | null
          patient_id: string
          request_id: string | null
          title: string | null
          updated_at: string | null
          updated_by: string | null
        }
        Insert: {
          appointment_id?: string | null
          clinic_id: string
          clinical_date: string
          content: string
          created_at?: string
          created_by: string
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          kind?: string
          module_id: string
          parent_kind?: string | null
          parent_note_id?: string | null
          patient_id: string
          request_id?: string | null
          title?: string | null
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          appointment_id?: string | null
          clinic_id?: string
          clinical_date?: string
          content?: string
          created_at?: string
          created_by?: string
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          kind?: string
          module_id?: string
          parent_kind?: string | null
          parent_note_id?: string | null
          patient_id?: string
          request_id?: string | null
          title?: string | null
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "clinical_notes_appointment_fk"
            columns: ["appointment_id", "clinic_id", "module_id", "patient_id"]
            isOneToOne: false
            referencedRelation: "appointments"
            referencedColumns: ["id", "clinic_id", "module_id", "patient_id"]
          },
          {
            foreignKeyName: "clinical_notes_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "clinical_notes_parent_fk"
            columns: ["parent_note_id", "parent_kind"]
            isOneToOne: false
            referencedRelation: "clinical_notes"
            referencedColumns: ["id", "kind"]
          },
          {
            foreignKeyName: "clinical_notes_patient_fk"
            columns: ["patient_id", "clinic_id", "module_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id", "clinic_id", "module_id"]
          },
        ]
      }
      clinics: {
        Row: {
          created_at: string
          id: string
          lifecycle_status: string
          name: string
          status_changed_at: string
          status_changed_by: string | null
          status_reason: string | null
          timezone: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          lifecycle_status?: string
          name: string
          status_changed_at?: string
          status_changed_by?: string | null
          status_reason?: string | null
          timezone?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          lifecycle_status?: string
          name?: string
          status_changed_at?: string
          status_changed_by?: string | null
          status_reason?: string | null
          timezone?: string
          updated_at?: string
        }
        Relationships: []
      }
      commercial_coupon_plans: {
        Row: {
          coupon_id: string
          plan_id: string
        }
        Insert: {
          coupon_id: string
          plan_id: string
        }
        Update: {
          coupon_id?: string
          plan_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "commercial_coupon_plans_coupon_id_fkey"
            columns: ["coupon_id"]
            isOneToOne: false
            referencedRelation: "commercial_coupons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commercial_coupon_plans_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "platform_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      commercial_coupon_redemptions: {
        Row: {
          benefit_ends_on: string
          clinic_id: string | null
          coupon_id: string
          id: string
          redeemed_at: string
          subscription_id: string | null
          user_id: string
        }
        Insert: {
          benefit_ends_on: string
          clinic_id?: string | null
          coupon_id: string
          id?: string
          redeemed_at?: string
          subscription_id?: string | null
          user_id: string
        }
        Update: {
          benefit_ends_on?: string
          clinic_id?: string | null
          coupon_id?: string
          id?: string
          redeemed_at?: string
          subscription_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "commercial_coupon_redemptions_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commercial_coupon_redemptions_coupon_id_fkey"
            columns: ["coupon_id"]
            isOneToOne: false
            referencedRelation: "commercial_coupons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commercial_coupon_redemptions_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "clinic_subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      commercial_coupons: {
        Row: {
          active: boolean
          allowed_email: string
          benefit_days: number
          code: string
          created_at: string
          description: string | null
          discount_percent: number
          id: string
          max_redemptions_per_user: number
          max_total_redemptions: number
          updated_at: string
          valid_from: string
          valid_until: string | null
        }
        Insert: {
          active?: boolean
          allowed_email: string
          benefit_days: number
          code: string
          created_at?: string
          description?: string | null
          discount_percent: number
          id?: string
          max_redemptions_per_user?: number
          max_total_redemptions?: number
          updated_at?: string
          valid_from?: string
          valid_until?: string | null
        }
        Update: {
          active?: boolean
          allowed_email?: string
          benefit_days?: number
          code?: string
          created_at?: string
          description?: string | null
          discount_percent?: number
          id?: string
          max_redemptions_per_user?: number
          max_total_redemptions?: number
          updated_at?: string
          valid_from?: string
          valid_until?: string | null
        }
        Relationships: []
      }
      finance_categories: {
        Row: {
          active: boolean
          clinic_id: string
          created_at: string
          created_by: string | null
          id: string
          kind: string
          module_id: string
          name: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          clinic_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind: string
          module_id: string
          name: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          clinic_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          module_id?: string
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "finance_categories_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "finance_categories_module_id_clinic_id_fkey"
            columns: ["module_id", "clinic_id"]
            isOneToOne: false
            referencedRelation: "clinic_modules"
            referencedColumns: ["id", "clinic_id"]
          },
        ]
      }
      finance_entries: {
        Row: {
          amount_cents: number
          cancel_reason: string | null
          category_id: string
          clinic_id: string
          competence_date: string
          cost_type: string | null
          created_at: string
          created_by: string
          description: string
          effective_date: string
          id: string
          kind: string
          module_id: string
          notes: string | null
          payable_id: string | null
          request_id: string
          status: string
          updated_at: string
        }
        Insert: {
          amount_cents: number
          cancel_reason?: string | null
          category_id: string
          clinic_id: string
          competence_date: string
          cost_type?: string | null
          created_at?: string
          created_by: string
          description: string
          effective_date: string
          id?: string
          kind: string
          module_id: string
          notes?: string | null
          payable_id?: string | null
          request_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          cancel_reason?: string | null
          category_id?: string
          clinic_id?: string
          competence_date?: string
          cost_type?: string | null
          created_at?: string
          created_by?: string
          description?: string
          effective_date?: string
          id?: string
          kind?: string
          module_id?: string
          notes?: string | null
          payable_id?: string | null
          request_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "finance_entries_category_id_clinic_id_module_id_kind_fkey"
            columns: ["category_id", "clinic_id", "module_id", "kind"]
            isOneToOne: false
            referencedRelation: "finance_categories"
            referencedColumns: ["id", "clinic_id", "module_id", "kind"]
          },
          {
            foreignKeyName: "finance_entries_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "finance_entries_module_id_clinic_id_fkey"
            columns: ["module_id", "clinic_id"]
            isOneToOne: false
            referencedRelation: "clinic_modules"
            referencedColumns: ["id", "clinic_id"]
          },
          {
            foreignKeyName: "finance_entries_payable_id_fkey"
            columns: ["payable_id"]
            isOneToOne: false
            referencedRelation: "finance_payables"
            referencedColumns: ["id"]
          },
        ]
      }
      finance_events: {
        Row: {
          action: string
          actor: string | null
          amount_cents: number | null
          clinic_id: string
          created_at: string
          entity: string
          entity_id: string
          id: string
          module_id: string
        }
        Insert: {
          action: string
          actor?: string | null
          amount_cents?: number | null
          clinic_id: string
          created_at?: string
          entity: string
          entity_id: string
          id?: string
          module_id: string
        }
        Update: {
          action?: string
          actor?: string | null
          amount_cents?: number | null
          clinic_id?: string
          created_at?: string
          entity?: string
          entity_id?: string
          id?: string
          module_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "finance_events_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
        ]
      }
      finance_payables: {
        Row: {
          amount_cents: number
          cancel_reason: string | null
          category_id: string
          clinic_id: string
          cost_type: string
          created_at: string
          created_by: string
          description: string
          due_date: string
          id: string
          is_recurring: boolean
          kind: string
          module_id: string
          notes: string | null
          paid_on: string | null
          replicated_from_id: string | null
          request_id: string
          status: string
          supplier: string | null
          updated_at: string
        }
        Insert: {
          amount_cents: number
          cancel_reason?: string | null
          category_id: string
          clinic_id: string
          cost_type?: string
          created_at?: string
          created_by: string
          description: string
          due_date: string
          id?: string
          is_recurring?: boolean
          kind?: string
          module_id: string
          notes?: string | null
          paid_on?: string | null
          replicated_from_id?: string | null
          request_id: string
          status?: string
          supplier?: string | null
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          cancel_reason?: string | null
          category_id?: string
          clinic_id?: string
          cost_type?: string
          created_at?: string
          created_by?: string
          description?: string
          due_date?: string
          id?: string
          is_recurring?: boolean
          kind?: string
          module_id?: string
          notes?: string | null
          paid_on?: string | null
          replicated_from_id?: string | null
          request_id?: string
          status?: string
          supplier?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "finance_payables_category_id_clinic_id_module_id_kind_fkey"
            columns: ["category_id", "clinic_id", "module_id", "kind"]
            isOneToOne: false
            referencedRelation: "finance_categories"
            referencedColumns: ["id", "clinic_id", "module_id", "kind"]
          },
          {
            foreignKeyName: "finance_payables_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "finance_payables_module_id_clinic_id_fkey"
            columns: ["module_id", "clinic_id"]
            isOneToOne: false
            referencedRelation: "clinic_modules"
            referencedColumns: ["id", "clinic_id"]
          },
          {
            foreignKeyName: "finance_payables_replicated_from_id_fkey"
            columns: ["replicated_from_id"]
            isOneToOne: false
            referencedRelation: "finance_payables"
            referencedColumns: ["id"]
          },
        ]
      }
      finance_period_events: {
        Row: {
          action: string
          actor: string | null
          clinic_id: string
          closing_cents: number | null
          competence: string
          created_at: string
          expense_cents: number | null
          id: string
          income_cents: number | null
          module_id: string
          opening_cents: number | null
          period_id: string
          reason: string | null
          result_cents: number | null
          version: number
        }
        Insert: {
          action: string
          actor?: string | null
          clinic_id: string
          closing_cents?: number | null
          competence: string
          created_at?: string
          expense_cents?: number | null
          id?: string
          income_cents?: number | null
          module_id: string
          opening_cents?: number | null
          period_id: string
          reason?: string | null
          result_cents?: number | null
          version?: number
        }
        Update: {
          action?: string
          actor?: string | null
          clinic_id?: string
          closing_cents?: number | null
          competence?: string
          created_at?: string
          expense_cents?: number | null
          id?: string
          income_cents?: number | null
          module_id?: string
          opening_cents?: number | null
          period_id?: string
          reason?: string | null
          result_cents?: number | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "finance_period_events_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "finance_period_events_module_id_fkey"
            columns: ["module_id"]
            isOneToOne: false
            referencedRelation: "clinic_modules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "finance_period_events_period_id_fkey"
            columns: ["period_id"]
            isOneToOne: false
            referencedRelation: "finance_periods"
            referencedColumns: ["id"]
          },
        ]
      }
      finance_periods: {
        Row: {
          clinic_id: string
          closed_at: string | null
          closed_by: string | null
          closing_cents: number
          closings: number
          competence: string
          created_at: string
          expense_cents: number
          id: string
          income_cents: number
          module_id: string
          opening_cents: number
          reopen_reason: string | null
          reopened_at: string | null
          reopened_by: string | null
          result_cents: number
          status: string
          updated_at: string
        }
        Insert: {
          clinic_id: string
          closed_at?: string | null
          closed_by?: string | null
          closing_cents?: number
          closings?: number
          competence: string
          created_at?: string
          expense_cents?: number
          id?: string
          income_cents?: number
          module_id: string
          opening_cents?: number
          reopen_reason?: string | null
          reopened_at?: string | null
          reopened_by?: string | null
          result_cents?: number
          status?: string
          updated_at?: string
        }
        Update: {
          clinic_id?: string
          closed_at?: string | null
          closed_by?: string | null
          closing_cents?: number
          closings?: number
          competence?: string
          created_at?: string
          expense_cents?: number
          id?: string
          income_cents?: number
          module_id?: string
          opening_cents?: number
          reopen_reason?: string | null
          reopened_at?: string | null
          reopened_by?: string | null
          result_cents?: number
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "finance_periods_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "finance_periods_module_id_fkey"
            columns: ["module_id"]
            isOneToOne: false
            referencedRelation: "clinic_modules"
            referencedColumns: ["id"]
          },
        ]
      }
      patient_authorization_items: {
        Row: {
          authorization_id: string
          clinic_id: string
          created_at: string
          id: string
          prior_used_sessions: number
          specialty_id: string | null
          total_sessions: number
          unit_price_cents: number
          updated_at: string
        }
        Insert: {
          authorization_id: string
          clinic_id: string
          created_at?: string
          id?: string
          prior_used_sessions?: number
          specialty_id?: string | null
          total_sessions: number
          unit_price_cents: number
          updated_at?: string
        }
        Update: {
          authorization_id?: string
          clinic_id?: string
          created_at?: string
          id?: string
          prior_used_sessions?: number
          specialty_id?: string | null
          total_sessions?: number
          unit_price_cents?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "patient_authorization_items_authorization_id_fkey"
            columns: ["authorization_id"]
            isOneToOne: false
            referencedRelation: "patient_authorizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "patient_authorization_items_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "patient_authorization_items_specialty_id_fkey"
            columns: ["specialty_id"]
            isOneToOne: false
            referencedRelation: "specialties"
            referencedColumns: ["id"]
          },
        ]
      }
      patient_authorizations: {
        Row: {
          clinic_id: string
          created_at: string
          created_by: string | null
          id: string
          module_id: string
          notes: string | null
          number: string
          patient_id: string
          patient_plan_id: string
          plan_id: string
          prior_used_sessions: number
          specialty_id: string | null
          status: string
          total_sessions: number
          unit_price_cents: number
          updated_at: string
          valid_from: string
          valid_until: string
        }
        Insert: {
          clinic_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          module_id: string
          notes?: string | null
          number: string
          patient_id: string
          patient_plan_id: string
          plan_id: string
          prior_used_sessions?: number
          specialty_id?: string | null
          status?: string
          total_sessions: number
          unit_price_cents: number
          updated_at?: string
          valid_from: string
          valid_until: string
        }
        Update: {
          clinic_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          module_id?: string
          notes?: string | null
          number?: string
          patient_id?: string
          patient_plan_id?: string
          plan_id?: string
          prior_used_sessions?: number
          specialty_id?: string | null
          status?: string
          total_sessions?: number
          unit_price_cents?: number
          updated_at?: string
          valid_from?: string
          valid_until?: string
        }
        Relationships: [
          {
            foreignKeyName: "pa_patient_plan_fk"
            columns: ["patient_plan_id", "clinic_id", "module_id", "patient_id"]
            isOneToOne: false
            referencedRelation: "patient_plans"
            referencedColumns: ["id", "clinic_id", "module_id", "patient_id"]
          },
          {
            foreignKeyName: "patient_authorizations_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "patient_authorizations_specialty_id_fkey"
            columns: ["specialty_id"]
            isOneToOne: false
            referencedRelation: "specialties"
            referencedColumns: ["id"]
          },
        ]
      }
      patient_plans: {
        Row: {
          active: boolean
          card_number: string | null
          clinic_id: string
          created_at: string
          created_by: string | null
          holder_name: string | null
          id: string
          module_id: string
          notes: string | null
          patient_id: string
          plan_id: string
          updated_at: string
          valid_until: string | null
        }
        Insert: {
          active?: boolean
          card_number?: string | null
          clinic_id: string
          created_at?: string
          created_by?: string | null
          holder_name?: string | null
          id?: string
          module_id: string
          notes?: string | null
          patient_id: string
          plan_id: string
          updated_at?: string
          valid_until?: string | null
        }
        Update: {
          active?: boolean
          card_number?: string | null
          clinic_id?: string
          created_at?: string
          created_by?: string | null
          holder_name?: string | null
          id?: string
          module_id?: string
          notes?: string | null
          patient_id?: string
          plan_id?: string
          updated_at?: string
          valid_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "patient_plans_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "patient_plans_patient_clinic_fk"
            columns: ["clinic_id", "patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["clinic_id", "id"]
          },
          {
            foreignKeyName: "patient_plans_patient_module_fk"
            columns: ["module_id", "patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["module_id", "id"]
          },
          {
            foreignKeyName: "patient_plans_plan_fk"
            columns: ["plan_id", "clinic_id", "module_id"]
            isOneToOne: false
            referencedRelation: "budget_plans"
            referencedColumns: ["id", "clinic_id", "module_id"]
          },
        ]
      }
      patients: {
        Row: {
          active: boolean
          birth_date: string | null
          clinic_id: string
          created_at: string
          created_by: string | null
          email: string | null
          id: string
          module_id: string
          name: string
          notes: string | null
          payer_type: string | null
          phone: string | null
          preferred_plan_id: string | null
          request_id: string | null
          updated_at: string
        }
        Insert: {
          active?: boolean
          birth_date?: string | null
          clinic_id: string
          created_at?: string
          created_by?: string | null
          email?: string | null
          id?: string
          module_id: string
          name: string
          notes?: string | null
          payer_type?: string | null
          phone?: string | null
          preferred_plan_id?: string | null
          request_id?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          birth_date?: string | null
          clinic_id?: string
          created_at?: string
          created_by?: string | null
          email?: string | null
          id?: string
          module_id?: string
          name?: string
          notes?: string | null
          payer_type?: string | null
          phone?: string | null
          preferred_plan_id?: string | null
          request_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "patients_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "patients_module_fkey"
            columns: ["clinic_id", "module_id"]
            isOneToOne: false
            referencedRelation: "clinic_modules"
            referencedColumns: ["clinic_id", "id"]
          },
          {
            foreignKeyName: "patients_preferred_plan_id_fkey"
            columns: ["preferred_plan_id"]
            isOneToOne: false
            referencedRelation: "budget_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      plan_invoices: {
        Row: {
          amount_cents: number
          cancel_reason: string | null
          canceled_at: string | null
          canceled_by: string | null
          clinic_id: string
          competence: string
          created_at: string
          created_by: string | null
          expected_on: string | null
          id: string
          issued_on: string
          module_id: string
          number: string
          patient_id: string
          plan_id: string
          request_id: string | null
          status: string
          updated_at: string
        }
        Insert: {
          amount_cents?: number
          cancel_reason?: string | null
          canceled_at?: string | null
          canceled_by?: string | null
          clinic_id: string
          competence: string
          created_at?: string
          created_by?: string | null
          expected_on?: string | null
          id?: string
          issued_on: string
          module_id: string
          number: string
          patient_id: string
          plan_id: string
          request_id?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          cancel_reason?: string | null
          canceled_at?: string | null
          canceled_by?: string | null
          clinic_id?: string
          competence?: string
          created_at?: string
          created_by?: string | null
          expected_on?: string | null
          id?: string
          issued_on?: string
          module_id?: string
          number?: string
          patient_id?: string
          plan_id?: string
          request_id?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "plan_invoices_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "plan_invoices_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "budget_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_admins: {
        Row: {
          active: boolean
          created_at: string
          id: string
          role: string
          updated_at: string
          user_id: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          role?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          role?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      platform_clinic_events: {
        Row: {
          actor: string | null
          clinic_id: string
          created_at: string
          from_status: string | null
          id: string
          reason: string | null
          request_id: string | null
          to_status: string
        }
        Insert: {
          actor?: string | null
          clinic_id: string
          created_at?: string
          from_status?: string | null
          id?: string
          reason?: string | null
          request_id?: string | null
          to_status: string
        }
        Update: {
          actor?: string | null
          clinic_id?: string
          created_at?: string
          from_status?: string | null
          id?: string
          reason?: string | null
          request_id?: string | null
          to_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "platform_clinic_events_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_plans: {
        Row: {
          active: boolean
          created_at: string
          description: string | null
          extra_module_price_cents: number | null
          extra_user_price_cents: number | null
          id: string
          included_modules: number
          included_users: number
          is_default: boolean
          monthly_price_cents: number | null
          name: string
          trial_days: number
          updated_at: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          description?: string | null
          extra_module_price_cents?: number | null
          extra_user_price_cents?: number | null
          id?: string
          included_modules?: number
          included_users?: number
          is_default?: boolean
          monthly_price_cents?: number | null
          name: string
          trial_days?: number
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          description?: string | null
          extra_module_price_cents?: number | null
          extra_user_price_cents?: number | null
          id?: string
          included_modules?: number
          included_users?: number
          is_default?: boolean
          monthly_price_cents?: number | null
          name?: string
          trial_days?: number
          updated_at?: string
        }
        Relationships: []
      }
      platform_subscription_events: {
        Row: {
          action: string
          actor: string | null
          after: Json | null
          before: Json | null
          clinic_id: string | null
          created_at: string
          id: string
          plan_id: string | null
          reason: string | null
          request_id: string | null
        }
        Insert: {
          action: string
          actor?: string | null
          after?: Json | null
          before?: Json | null
          clinic_id?: string | null
          created_at?: string
          id?: string
          plan_id?: string | null
          reason?: string | null
          request_id?: string | null
        }
        Update: {
          action?: string
          actor?: string | null
          after?: Json | null
          before?: Json | null
          clinic_id?: string | null
          created_at?: string
          id?: string
          plan_id?: string | null
          reason?: string | null
          request_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "platform_subscription_events_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "platform_subscription_events_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "platform_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      professional_availability: {
        Row: {
          clinic_id: string
          created_at: string
          end_minute: number
          id: string
          module_id: string
          professional_id: string
          start_minute: number
          updated_at: string
          weekday: number
        }
        Insert: {
          clinic_id: string
          created_at?: string
          end_minute: number
          id?: string
          module_id: string
          professional_id: string
          start_minute: number
          updated_at?: string
          weekday: number
        }
        Update: {
          clinic_id?: string
          created_at?: string
          end_minute?: number
          id?: string
          module_id?: string
          professional_id?: string
          start_minute?: number
          updated_at?: string
          weekday?: number
        }
        Relationships: [
          {
            foreignKeyName: "availability_module_fkey"
            columns: ["clinic_id", "module_id"]
            isOneToOne: false
            referencedRelation: "clinic_modules"
            referencedColumns: ["clinic_id", "id"]
          },
          {
            foreignKeyName: "availability_professional_fkey"
            columns: ["clinic_id", "professional_id"]
            isOneToOne: false
            referencedRelation: "professionals"
            referencedColumns: ["clinic_id", "id"]
          },
          {
            foreignKeyName: "professional_availability_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
        ]
      }
      professional_blocks: {
        Row: {
          clinic_id: string
          created_at: string
          created_by: string | null
          ends_at: string
          id: string
          professional_id: string
          reason: string | null
          starts_at: string
          updated_at: string
        }
        Insert: {
          clinic_id: string
          created_at?: string
          created_by?: string | null
          ends_at: string
          id?: string
          professional_id: string
          reason?: string | null
          starts_at: string
          updated_at?: string
        }
        Update: {
          clinic_id?: string
          created_at?: string
          created_by?: string | null
          ends_at?: string
          id?: string
          professional_id?: string
          reason?: string | null
          starts_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "block_professional_fkey"
            columns: ["clinic_id", "professional_id"]
            isOneToOne: false
            referencedRelation: "professionals"
            referencedColumns: ["clinic_id", "id"]
          },
          {
            foreignKeyName: "professional_blocks_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
        ]
      }
      professional_modules: {
        Row: {
          clinic_id: string
          created_at: string
          module_id: string
          professional_id: string
        }
        Insert: {
          clinic_id: string
          created_at?: string
          module_id: string
          professional_id: string
        }
        Update: {
          clinic_id?: string
          created_at?: string
          module_id?: string
          professional_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "professional_modules_clinic_id_module_id_fkey"
            columns: ["clinic_id", "module_id"]
            isOneToOne: false
            referencedRelation: "clinic_modules"
            referencedColumns: ["clinic_id", "id"]
          },
          {
            foreignKeyName: "professional_modules_clinic_id_professional_id_fkey"
            columns: ["clinic_id", "professional_id"]
            isOneToOne: false
            referencedRelation: "professionals"
            referencedColumns: ["clinic_id", "id"]
          },
        ]
      }
      professional_specialties: {
        Row: {
          clinic_id: string
          created_at: string
          professional_id: string
          specialty_id: string
        }
        Insert: {
          clinic_id: string
          created_at?: string
          professional_id: string
          specialty_id: string
        }
        Update: {
          clinic_id?: string
          created_at?: string
          professional_id?: string
          specialty_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "professional_specialties_clinic_id_professional_id_fkey"
            columns: ["clinic_id", "professional_id"]
            isOneToOne: false
            referencedRelation: "professionals"
            referencedColumns: ["clinic_id", "id"]
          },
          {
            foreignKeyName: "professional_specialties_clinic_id_specialty_id_fkey"
            columns: ["clinic_id", "specialty_id"]
            isOneToOne: false
            referencedRelation: "specialties"
            referencedColumns: ["clinic_id", "id"]
          },
        ]
      }
      professionals: {
        Row: {
          active: boolean
          clinic_id: string
          color: string
          council_number: string | null
          council_type: string | null
          council_uf: string | null
          created_at: string
          id: string
          name: string
          request_id: string | null
          updated_at: string
        }
        Insert: {
          active?: boolean
          clinic_id: string
          color?: string
          council_number?: string | null
          council_type?: string | null
          council_uf?: string | null
          created_at?: string
          id?: string
          name: string
          request_id?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          clinic_id?: string
          color?: string
          council_number?: string | null
          council_type?: string | null
          council_uf?: string | null
          created_at?: string
          id?: string
          name?: string
          request_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "professionals_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
        ]
      }
      specialties: {
        Row: {
          clinic_id: string
          created_at: string
          id: string
          module_id: string
          name: string
          updated_at: string
        }
        Insert: {
          clinic_id: string
          created_at?: string
          id?: string
          module_id: string
          name: string
          updated_at?: string
        }
        Update: {
          clinic_id?: string
          created_at?: string
          id?: string
          module_id?: string
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "specialties_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "clinics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "specialties_clinic_id_module_id_fkey"
            columns: ["clinic_id", "module_id"]
            isOneToOne: false
            referencedRelation: "clinic_modules"
            referencedColumns: ["clinic_id", "id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accept_clinic_invite: { Args: { _token: string }; Returns: Json }
      add_clinical_note_addendum: {
        Args: { _content: string; _note_id: string; _request_id?: string }
        Returns: string
      }
      appointment_effective_specialty: {
        Args: { _appointment_id: string }
        Returns: string
      }
      approve_budget: {
        Args: {
          _budget_id: string
          _first_due: string
          _installments: number
          _request_id: string
        }
        Returns: number
      }
      assert_can_grant: {
        Args: {
          _clinic_id: string
          _module_ids: string[]
          _permissions: Database["public"]["Enums"]["app_permission"][]
          _role: string
        }
        Returns: undefined
      }
      assert_period_open: {
        Args: { _clinic_id: string; _d: string; _module_id: string }
        Returns: undefined
      }
      assert_professional_scope: {
        Args: {
          _clinic_id: string
          _module_ids: string[]
          _professional_id: string
          _role: string
        }
        Returns: undefined
      }
      attachment_object_readable: { Args: { _name: string }; Returns: boolean }
      attachment_object_writable: { Args: { _name: string }; Returns: boolean }
      authorization_item_pending_sessions: {
        Args: { _exclude_appointment?: string; _item_id: string }
        Returns: number
      }
      authorization_item_reserved_sessions: {
        Args: { _exclude_appointment?: string; _item_id: string }
        Returns: number
      }
      authorization_item_used_sessions: {
        Args: { _item_id: string }
        Returns: number
      }
      authorization_used_sessions: {
        Args: { _auth_id: string }
        Returns: number
      }
      authorize_attachment_download: {
        Args: { _attachment_id: string }
        Returns: string
      }
      budget_load: {
        Args: { _budget_id: string }
        Returns: {
          approve_request_id: string | null
          approved_at: string | null
          cancel_reason: string | null
          clinic_id: string
          created_at: string
          created_by: string
          discount_cents: number
          gross_cents: number
          id: string
          module_id: string
          notes: string | null
          number: number
          patient_id: string
          payer: string
          plan_id: string | null
          reject_reason: string | null
          request_id: string | null
          status: string
          total_cents: number
          updated_at: string
          valid_until: string | null
        }
        SetofOptions: {
          from: "*"
          to: "budgets"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      budget_log: {
        Args: {
          _action: string
          _b: Database["public"]["Tables"]["budgets"]["Row"]
          _detail: string
        }
        Returns: undefined
      }
      can_access_individual_patient: {
        Args: { _clinic_id: string; _module_id: string; _patient_id: string }
        Returns: boolean
      }
      can_change_professional: {
        Args: {
          _clinic_id: string
          _perm: Database["public"]["Enums"]["app_permission"]
          _professional_id: string
        }
        Returns: boolean
      }
      can_manage_clinic: { Args: { _clinic_id: string }; Returns: boolean }
      can_see_appointment: {
        Args: {
          _clinic_id: string
          _module_id: string
          _professional_id: string
        }
        Returns: boolean
      }
      can_see_charge: { Args: { _charge_id: string }; Returns: boolean }
      can_see_clinical_patient: {
        Args: { _clinic_id: string; _module_id: string; _patient_id: string }
        Returns: boolean
      }
      can_see_patient: { Args: { _patient_id: string }; Returns: boolean }
      can_see_patient_row: {
        Args: { _clinic_id: string; _module_id: string; _patient_id: string }
        Returns: boolean
      }
      can_see_professional: {
        Args: { _clinic_id: string; _professional_id: string }
        Returns: boolean
      }
      can_view_module: {
        Args: { _clinic_id: string; _module_id: string }
        Returns: boolean
      }
      cancel_appointment: {
        Args: { _appointment_id: string; _reason?: string }
        Returns: undefined
      }
      cancel_charge: {
        Args: { _charge_id: string; _reason: string }
        Returns: undefined
      }
      cancel_finance_entry: {
        Args: { _id: string; _reason: string }
        Returns: undefined
      }
      cancel_payable: {
        Args: { _id: string; _reason: string }
        Returns: undefined
      }
      cancel_plan_invoice: {
        Args: { _invoice_id: string; _reason: string }
        Returns: undefined
      }
      charge_payable_cents: { Args: { _charge_id: string }; Returns: number }
      charge_received_cents: { Args: { _charge_id: string }; Returns: number }
      charge_received_particular_cents: {
        Args: { _charge_id: string }
        Returns: number
      }
      charge_received_plan_cents: {
        Args: { _charge_id: string }
        Returns: number
      }
      charges_by_professional: {
        Args: {
          _clinic_id: string
          _from?: string
          _module_ids?: string[]
          _professional_id?: string
          _to?: string
        }
        Returns: {
          appointments_count: number
          generated_cents: number
          pending_cents: number
          professional_id: string
          professional_name: string
          received_cents: number
        }[]
      }
      clinic_commercial_snapshot: {
        Args: { _clinic_id: string }
        Returns: Json
      }
      clinic_is_operational: { Args: { _clinic_id: string }; Returns: boolean }
      clinic_member_id: { Args: { _clinic_id: string }; Returns: string }
      clinic_module_limit: { Args: { _clinic_id: string }; Returns: number }
      clinic_role_of: { Args: { _clinic_id: string }; Returns: string }
      clinic_subscription_overview: {
        Args: { _clinic_id: string }
        Returns: Json
      }
      clinic_timezone: { Args: { _clinic_id: string }; Returns: string }
      clinic_user_limit: { Args: { _clinic_id: string }; Returns: number }
      clinical_note_can_manage: {
        Args: { _n: Database["public"]["Tables"]["clinical_notes"]["Row"] }
        Returns: boolean
      }
      close_finance_period: {
        Args: { _clinic_id: string; _competence: string; _module_id: string }
        Returns: Json
      }
      commercial_monthly_total_cents: {
        Args: { _contracted_modules: number; _plan_id: string }
        Returns: number
      }
      compatible_authorization_items: {
        Args: {
          _day: string
          _exclude_appointment?: string
          _exclude_charge?: string
          _module_id: string
          _patient_id: string
          _specialty_id: string
        }
        Returns: {
          authorization_id: string
          available_sessions: number
          item_id: string
          patient_plan_id: string
          pending_sessions: number
          reserved_sessions: number
          total_sessions: number
          used_sessions: number
        }[]
      }
      create_clinic_invite: {
        Args: {
          _clinic_id: string
          _email: string
          _module_ids?: string[]
          _permissions?: string[]
          _professional_id?: string
          _role: string
        }
        Returns: Json
      }
      create_clinic_with_first_module: {
        Args: {
          _clinic_name: string
          _module_color?: string
          _module_name: string
        }
        Returns: string
      }
      create_plan_invoice: {
        Args: {
          _charge_ids: string[]
          _competence: string
          _expected_on?: string
          _issued_on: string
          _number: string
          _request_id?: string
        }
        Returns: string
      }
      delete_appointment: {
        Args: { _appointment_id: string }
        Returns: undefined
      }
      delete_clinical_note: { Args: { _note_id: string }; Returns: undefined }
      edit_clinical_note: {
        Args: {
          _clinical_date?: string
          _content: string
          _note_id: string
          _title?: string
        }
        Returns: undefined
      }
      effective_member_professional_id: {
        Args: { _clinic_id: string; _module_id: string }
        Returns: string
      }
      finalize_clinical_attachment: {
        Args: { _attachment_id: string }
        Returns: undefined
      }
      finance_flow: {
        Args: {
          _clinic_id: string
          _custo?: string
          _from?: string
          _limit?: number
          _module_ids?: string[]
          _offset?: number
          _origem?: string
          _situacao?: string
          _tipo?: string
          _to?: string
        }
        Returns: {
          amount_cents: number
          category_name: string
          cost_type: string
          description: string
          id: string
          kind: string
          module_id: string
          module_name: string
          occurred_on: string
          origin: string
          status: string
          total_count: number
        }[]
      }
      finance_last_closed: {
        Args: { _clinic_id: string; _module_id: string }
        Returns: string
      }
      finance_period_get: {
        Args: { _clinic_id: string; _competence: string; _module_id: string }
        Returns: Json
      }
      finance_period_history: {
        Args: { _clinic_id: string; _module_ids?: string[]; _months?: number }
        Returns: Json
      }
      finance_period_is_closed: {
        Args: { _clinic_id: string; _d: string; _module_id: string }
        Returns: boolean
      }
      finance_period_opening: {
        Args: { _clinic_id: string; _competence: string; _module_id: string }
        Returns: Json
      }
      finance_period_set_opening: {
        Args: {
          _clinic_id: string
          _competence: string
          _module_id: string
          _opening_cents: number
        }
        Returns: Json
      }
      finance_period_totals: {
        Args: { _clinic_id: string; _competence: string; _module_id: string }
        Returns: Json
      }
      finance_summary: {
        Args: {
          _clinic_id: string
          _from?: string
          _module_ids?: string[]
          _to?: string
        }
        Returns: Json
      }
      fits_availability: {
        Args: {
          _clinic_id: string
          _ends: string
          _module_id: string
          _professional_id: string
          _starts: string
        }
        Returns: boolean
      }
      get_appointment_authorization: {
        Args: { _appointment_id: string }
        Returns: Json
      }
      get_appointment_finance: {
        Args: { _appointment_id: string }
        Returns: Json
      }
      get_budget: { Args: { _budget_id: string }; Returns: Json }
      has_any_module_perm: {
        Args: {
          _clinic_id: string
          _perm: Database["public"]["Enums"]["app_permission"]
        }
        Returns: boolean
      }
      has_clinic_perm: {
        Args: {
          _clinic_id: string
          _perm: Database["public"]["Enums"]["app_permission"]
        }
        Returns: boolean
      }
      has_module_perm: {
        Args: {
          _clinic_id: string
          _module_id: string
          _perm: Database["public"]["Enums"]["app_permission"]
        }
        Returns: boolean
      }
      hits_block: {
        Args: { _ends: string; _professional_id: string; _starts: string }
        Returns: boolean
      }
      indicators_by_professional: {
        Args: {
          _clinic_id: string
          _from?: string
          _module_ids?: string[]
          _professional_id?: string
          _to?: string
        }
        Returns: {
          cobrado_cents: number
          concluidos: number
          professional_id: string
          professional_name: string
          recebido_cents: number
        }[]
      }
      indicators_details: {
        Args: {
          _clinic_id: string
          _from?: string
          _kind: string
          _limit?: number
          _module_ids?: string[]
          _offset?: number
          _professional_id?: string
          _to?: string
        }
        Returns: {
          amount_cents: number
          modulo: string
          occurred: string
          situacao: string
          subtitulo: string
          titulo: string
          total_cents: number
          total_count: number
        }[]
      }
      indicators_scope: {
        Args: { _clinic_id: string; _module_ids?: string[] }
        Returns: string[]
      }
      indicators_summary: {
        Args: {
          _clinic_id: string
          _from?: string
          _module_ids?: string[]
          _professional_id?: string
          _to?: string
        }
        Returns: Json
      }
      is_clinic_linked: { Args: { _clinic_id: string }; Returns: boolean }
      is_clinic_member: { Args: { _clinic_id: string }; Returns: boolean }
      is_clinic_owner: { Args: { _clinic_id: string }; Returns: boolean }
      is_own_member: { Args: { _member_id: string }; Returns: boolean }
      is_platform_admin: { Args: never; Returns: boolean }
      launch_appointment_plan_charge: {
        Args: {
          _appointment_id: string
          _copay_cents?: number
          _description?: string
          _due_date?: string
        }
        Returns: string
      }
      list_anamnesis_responses: {
        Args: { _limit?: number; _offset?: number; _patient_id: string }
        Returns: Json
      }
      list_anamnesis_templates: {
        Args: { _clinic_id: string; _module_id: string; _only_active?: boolean }
        Returns: Json
      }
      list_appointment_authorization_options: {
        Args: {
          _appointment_id?: string
          _day: string
          _module_id: string
          _patient_id: string
          _specialty_id: string
        }
        Returns: Json
      }
      list_audit: {
        Args: { _entity: string; _entity_id: string; _limit?: number }
        Returns: {
          action: string
          actor_name: string
          changes: Json
          created_at: string
        }[]
      }
      list_budget_plans: {
        Args: {
          _clinic_id: string
          _module_ids?: string[]
          _only_active?: boolean
        }
        Returns: {
          active: boolean
          id: string
          in_use: boolean
          module_id: string
          module_name: string
          name: string
          notes: string
          operator: string
        }[]
      }
      list_budgets: {
        Args: { _patient_id: string }
        Returns: {
          created_at: string
          id: string
          number: number
          payer: string
          plan_name: string
          status: string
          total_cents: number
          valid_until: string
        }[]
      }
      list_charges: {
        Args: {
          _clinic_id: string
          _from?: string
          _limit?: number
          _module_ids?: string[]
          _offset?: number
          _professional_id?: string
          _search?: string
          _situacao?: string
          _to?: string
        }
        Returns: {
          amount_cents: number
          appointment_id: string
          charge_id: string
          due_date: string
          module_id: string
          module_name: string
          patient_name: string
          professional_name: string
          received_cents: number
          starts_at: string
          status: string
          total_count: number
        }[]
      }
      list_clinic_access_audit: {
        Args: { _clinic_id: string; _limit?: number }
        Returns: {
          action: string
          actor_email: string
          after: Json
          before: Json
          created_at: string
          id: string
          target_email: string
        }[]
      }
      list_clinic_members: {
        Args: { _clinic_id: string }
        Returns: {
          active: boolean
          created_at: string
          display_name: string
          email: string
          id: string
          is_self: boolean
          module_ids: string[]
          permissions: string[]
          professional_id: string
          role: string
          user_id: string
        }[]
      }
      list_clinical_attachments: {
        Args: { _category?: string; _patient_id: string }
        Returns: Json
      }
      list_clinical_note_history: {
        Args: { _patient_id: string }
        Returns: {
          action: string
          actor_name: string
          created_at: string
          note_id: string
          prev_clinical_date: string
          prev_content: string
          prev_title: string
        }[]
      }
      list_clinical_notes: {
        Args: { _limit?: number; _offset?: number; _patient_id: string }
        Returns: {
          appointment_id: string
          appointment_starts_at: string
          author_email: string
          author_name: string
          can_manage: boolean
          clinical_date: string
          content: string
          created_at: string
          id: string
          kind: string
          parent_note_id: string
          title: string
          total_count: number
          updated_at: string
          updated_by_name: string
        }[]
      }
      list_deleted_appointments: {
        Args: { _clinic_id: string; _limit?: number; _module_ids?: string[] }
        Returns: {
          actor_name: string
          appointment_id: string
          deleted_at: string
          ends_at: string
          module_id: string
          patient_name: string
          professional_name: string
          starts_at: string
        }[]
      }
      list_finance_categories: {
        Args: {
          _clinic_id: string
          _kind?: string
          _module_ids?: string[]
          _only_active?: boolean
        }
        Returns: {
          active: boolean
          id: string
          in_use: boolean
          kind: string
          module_id: string
          module_name: string
          name: string
        }[]
      }
      list_finance_period_events: {
        Args: {
          _clinic_id: string
          _competence?: string
          _limit?: number
          _module_id: string
        }
        Returns: Json
      }
      list_note_templates: {
        Args: { _clinic_id: string; _module_id: string; _only_active?: boolean }
        Returns: {
          active: boolean
          body: string
          id: string
          name: string
        }[]
      }
      list_patient_authorizations: {
        Args: { _patient_id: string }
        Returns: {
          id: string
          invoiced_sessions: number
          items: Json
          notes: string
          number: string
          patient_plan_id: string
          plan_id: string
          plan_name: string
          prior_used_sessions: number
          remaining_sessions: number
          specialty_id: string
          specialty_name: string
          status: string
          total_cents: number
          total_sessions: number
          unit_price_cents: number
          used_sessions: number
          valid_from: string
          valid_until: string
        }[]
      }
      list_patient_plan_options: {
        Args: { _module_id: string }
        Returns: {
          id: string
          name: string
          operator: string
        }[]
      }
      list_patient_plans: {
        Args: { _only_active?: boolean; _patient_id: string }
        Returns: {
          active: boolean
          card_number: string
          holder_name: string
          id: string
          notes: string
          operator: string
          plan_active: boolean
          plan_id: string
          plan_name: string
          valid_until: string
        }[]
      }
      list_payables: {
        Args: {
          _clinic_id: string
          _custo?: string
          _from?: string
          _limit?: number
          _module_ids?: string[]
          _offset?: number
          _recorrencia?: string
          _search?: string
          _situacao?: string
          _to?: string
        }
        Returns: {
          amount_cents: number
          category_name: string
          cost_type: string
          description: string
          due_date: string
          has_replica: boolean
          id: string
          is_recurring: boolean
          module_id: string
          module_name: string
          notes: string
          paid_on: string
          replicated_from_id: string
          status: string
          supplier: string
          total_count: number
        }[]
      }
      list_plan_charges: {
        Args: {
          _clinic_id: string
          _from?: string
          _limit?: number
          _module_ids?: string[]
          _offset?: number
          _plan_id?: string
          _search?: string
          _situacao?: string
          _to?: string
        }
        Returns: {
          amount_cents: number
          appointment_id: string
          charge_id: string
          due_date: string
          module_id: string
          module_name: string
          patient_name: string
          plan_billing_status: string
          plan_expected_cents: number
          plan_last_received_on: string
          plan_name: string
          plan_operator: string
          plan_protocol: string
          plan_received_cents: number
          plan_requested_on: string
          starts_at: string
          status: string
          total_count: number
        }[]
      }
      list_plan_closing: {
        Args: {
          _clinic_id: string
          _competence: string
          _module_ids: string[]
          _plan_id?: string
        }
        Returns: {
          amount_cents: number
          appointment_status: string
          authorization_id: string
          authorization_number: string
          charge_id: string
          module_id: string
          module_name: string
          patient_id: string
          patient_name: string
          plan_id: string
          plan_name: string
          session_date: string
        }[]
      }
      list_plan_invoices: {
        Args: { _clinic_id: string; _module_ids: string[]; _situacao?: string }
        Returns: {
          amount_cents: number
          competence: string
          expected_on: string
          id: string
          issued_on: string
          module_id: string
          module_name: string
          number: string
          patient_name: string
          plan_name: string
          received_cents: number
          sessions: number
          status: string
        }[]
      }
      list_receivables: {
        Args: {
          _clinic_id: string
          _from?: string
          _limit?: number
          _module_ids?: string[]
          _offset?: number
          _origem?: string
          _search?: string
          _situacao?: string
          _to?: string
        }
        Returns: {
          amount_cents: number
          appointment_id: string
          budget_id: string
          charge_id: string
          due_date: string
          module_id: string
          module_name: string
          origin: string
          patient_id: string
          patient_name: string
          received_cents: number
          reference: string
          status: string
          total_count: number
        }[]
      }
      log_access_audit: {
        Args: {
          _action: string
          _after: Json
          _before: Json
          _clinic_id: string
          _email: string
          _invite_id: string
          _member_id: string
        }
        Returns: undefined
      }
      log_charge_event: {
        Args: {
          _action: string
          _amount: number
          _charge_id: string
          _clinic_id: string
          _detail: string
        }
        Returns: undefined
      }
      log_finance_event: {
        Args: {
          _action: string
          _amount_cents?: number
          _clinic_id: string
          _entity: string
          _entity_id: string
          _module_id: string
        }
        Returns: undefined
      }
      mark_charge_plan_billed: {
        Args: {
          _charge_id: string
          _protocol?: string
          _request_id?: string
          _requested_on?: string
        }
        Returns: boolean
      }
      member_professional_id: { Args: { _clinic_id: string }; Returns: string }
      member_snapshot: { Args: { _member_id: string }; Returns: Json }
      my_pending_workspaces: { Args: never; Returns: Json }
      next_month_due: { Args: { _d: string }; Returns: string }
      normalize_anamnesis_questions: { Args: { _q: Json }; Returns: Json }
      pay_payable: {
        Args: { _id: string; _paid_on: string; _request_id: string }
        Returns: string
      }
      peek_clinic_invite: { Args: { _token: string }; Returns: Json }
      permission_scope: {
        Args: { _p: Database["public"]["Enums"]["app_permission"] }
        Returns: string
      }
      plan_finance_summary: {
        Args: {
          _clinic_id: string
          _from?: string
          _module_ids?: string[]
          _to?: string
        }
        Returns: Json
      }
      plan_invoice_received_cents: {
        Args: { _invoice_id: string }
        Returns: number
      }
      platform_admin_role: { Args: never; Returns: string }
      platform_commercial_action: {
        Args: {
          _action: string
          _clinic_id: string
          _reason?: string
          _request_id: string
        }
        Returns: Json
      }
      platform_get_clinic: { Args: { _clinic_id: string }; Returns: Json }
      platform_get_subscription: { Args: { _clinic_id: string }; Returns: Json }
      platform_list_clinics: {
        Args: {
          _page?: number
          _page_size?: number
          _search?: string
          _status?: string
        }
        Returns: Json
      }
      platform_list_plans: { Args: never; Returns: Json }
      platform_save_plan: {
        Args: {
          _description?: string
          _extra_module_price_cents?: number
          _extra_user_price_cents?: number
          _included_modules?: number
          _included_users?: number
          _monthly_price_cents?: number
          _name: string
          _plan_id?: string
          _trial_days?: number
        }
        Returns: Json
      }
      platform_session: { Args: never; Returns: Json }
      platform_set_clinic_status: {
        Args: {
          _clinic_id: string
          _reason?: string
          _request_id?: string
          _status: string
        }
        Returns: Json
      }
      platform_set_plan_active: {
        Args: { _active: boolean; _plan_id: string }
        Returns: Json
      }
      platform_update_subscription: {
        Args: {
          _admin_notes?: string
          _clinic_id: string
          _commercial_status: string
          _module_limit: number
          _next_due_on?: string
          _plan_id: string
          _reason?: string
          _request_id: string
          _trial_ends_on?: string
          _user_limit: number
        }
        Returns: Json
      }
      public_list_plans: { Args: never; Returns: Json }
      refund_charge_payment: {
        Args: {
          _amount_cents: number
          _payment_id: string
          _reason: string
          _refunded_on?: string
          _request_id?: string
        }
        Returns: string
      }
      register_arrival: {
        Args: { _appointment_id: string }
        Returns: undefined
      }
      register_charge_payment: {
        Args: {
          _amount_cents: number
          _charge_id: string
          _method: string
          _notes?: string
          _paid_on: string
          _request_id?: string
        }
        Returns: string
      }
      register_charge_payments: {
        Args: {
          _charge_id: string
          _lines: Json
          _notes?: string
          _paid_on: string
          _request_id?: string
        }
        Returns: number
      }
      register_plan_invoice_payment: {
        Args: {
          _amount_cents: number
          _invoice_id: string
          _method?: string
          _notes?: string
          _paid_on: string
          _request_id?: string
        }
        Returns: number
      }
      register_plan_payment: {
        Args: {
          _amount_cents: number
          _charge_id: string
          _method?: string
          _notes?: string
          _paid_on?: string
          _request_id?: string
        }
        Returns: string
      }
      remove_clinic_member: { Args: { _member_id: string }; Returns: undefined }
      reopen_finance_period: {
        Args: {
          _clinic_id: string
          _competence: string
          _module_id: string
          _reason: string
        }
        Returns: Json
      }
      replicate_payable: {
        Args: { _id: string; _request_id?: string }
        Returns: string
      }
      replicate_payables: { Args: { _ids: string[] }; Returns: Json }
      reserve_clinical_attachment: {
        Args: {
          _category: string
          _display_name: string
          _mime_type: string
          _patient_id: string
          _request_id: string
          _size_bytes: number
        }
        Returns: Json
      }
      revoke_clinic_invite: { Args: { _invite_id: string }; Returns: undefined }
      role_max_permissions: {
        Args: { _role: string }
        Returns: Database["public"]["Enums"]["app_permission"][]
      }
      save_anamnesis_response: {
        Args: {
          _answers: Json
          _clinical_date?: string
          _patient_id: string
          _request_id: string
          _template_id: string
        }
        Returns: string
      }
      save_anamnesis_template: {
        Args: {
          _active?: boolean
          _clinic_id: string
          _module_id: string
          _name: string
          _questions: Json
          _template_id?: string
        }
        Returns: string
      }
      save_budget: {
        Args: {
          _discount_cents?: number
          _id?: string
          _items: Json
          _notes?: string
          _patient_id: string
          _payer: string
          _plan_id?: string
          _request_id?: string
          _valid_until?: string
        }
        Returns: string
      }
      save_budget_plan: {
        Args: {
          _active?: boolean
          _clinic_id: string
          _id?: string
          _module_id: string
          _name: string
          _notes?: string
          _operator?: string
        }
        Returns: string
      }
      save_charge: {
        Args: {
          _amount_cents: number
          _appointment_id: string
          _description?: string
          _due_date?: string
          _patient_plan_id?: string
          _payer?: string
          _plan_expected_cents?: number
          _request_id?: string
        }
        Returns: string
      }
      save_clinical_note: {
        Args: {
          _appointment_id?: string
          _clinical_date?: string
          _content: string
          _patient_id: string
          _request_id?: string
          _title?: string
        }
        Returns: string
      }
      save_finance_category: {
        Args: {
          _active?: boolean
          _clinic_id: string
          _id?: string
          _kind: string
          _module_id: string
          _name: string
        }
        Returns: string
      }
      save_finance_entry: {
        Args: {
          _amount_cents: number
          _category_id: string
          _clinic_id: string
          _competence_date: string
          _cost_type?: string
          _description: string
          _effective_date: string
          _id?: string
          _kind: string
          _module_id: string
          _notes?: string
          _request_id: string
          _status: string
        }
        Returns: string
      }
      save_note_template: {
        Args: {
          _active?: boolean
          _body?: string
          _clinic_id: string
          _module_id: string
          _name: string
          _template_id?: string
        }
        Returns: string
      }
      save_patient: {
        Args: {
          _active: boolean
          _birth_date: string
          _clinic_id: string
          _email: string
          _module_id: string
          _name: string
          _notes: string
          _patient_id: string
          _payer: string
          _phone: string
          _plan_id: string
          _request_id: string
        }
        Returns: string
      }
      save_patient_authorization: {
        Args: {
          _id?: string
          _notes?: string
          _number: string
          _patient_plan_id: string
          _prior_used_sessions: number
          _specialty_id?: string
          _status?: string
          _total_sessions: number
          _unit_price_cents: number
          _valid_from: string
          _valid_until: string
        }
        Returns: string
      }
      save_patient_authorization_items: {
        Args: {
          _id?: string
          _items: Json
          _notes?: string
          _number: string
          _patient_plan_id: string
          _status?: string
          _valid_from: string
          _valid_until: string
        }
        Returns: string
      }
      save_patient_plan: {
        Args: {
          _active?: boolean
          _card_number?: string
          _holder_name?: string
          _id?: string
          _notes?: string
          _patient_id: string
          _plan_id: string
          _valid_until?: string
        }
        Returns: string
      }
      save_payable: {
        Args: {
          _amount_cents: number
          _category_id: string
          _clinic_id: string
          _cost_type?: string
          _description: string
          _due_date: string
          _id?: string
          _is_recurring?: boolean
          _module_id: string
          _notes?: string
          _request_id: string
          _supplier?: string
        }
        Returns: string
      }
      save_professional: {
        Args: {
          _clinic_id: string
          _color?: string
          _council_number?: string
          _council_type?: string
          _council_uf?: string
          _module_ids?: string[]
          _name: string
          _professional_id?: string
          _request_id?: string
          _specialty_ids?: string[]
        }
        Returns: string
      }
      set_appointment_authorization: {
        Args: {
          _appointment_id: string
          _item_id: string
          _specialty_id: string
        }
        Returns: undefined
      }
      set_appointment_notes: {
        Args: { _appointment_id: string; _notes: string }
        Returns: undefined
      }
      set_budget_status: {
        Args: { _budget_id: string; _reason?: string; _status: string }
        Returns: undefined
      }
      set_clinic_member_active: {
        Args: { _active: boolean; _member_id: string }
        Returns: undefined
      }
      signup_clinic: {
        Args: {
          _clinic_name: string
          _contracted_modules?: number
          _coupon_code?: string
          _module_color?: string
          _module_name: string
          _plan_id: string
          _request_id: string
        }
        Returns: Json
      }
      specialty_module_id: { Args: { _specialty_id: string }; Returns: string }
      to_permissions: {
        Args: { _names: string[] }
        Returns: Database["public"]["Enums"]["app_permission"][]
      }
      update_clinic_member: {
        Args: {
          _member_id: string
          _module_ids?: string[]
          _permissions?: string[]
          _professional_id?: string
          _role: string
        }
        Returns: undefined
      }
      user_display_name: { Args: { _user_id: string }; Returns: string }
    }
    Enums: {
      app_permission:
        | "clinica.editar"
        | "modulos.criar"
        | "equipe.gerenciar"
        | "historico.ver"
        | "modulo.ver"
        | "modulos.editar"
        | "modulos.inativar"
        | "modulos.excluir"
        | "especialidades.criar"
        | "especialidades.editar"
        | "especialidades.excluir"
        | "profissionais.ver"
        | "profissionais.criar"
        | "profissionais.editar"
        | "profissionais.inativar"
        | "profissionais.excluir"
        | "pacientes.ver"
        | "pacientes.criar"
        | "pacientes.editar"
        | "pacientes.inativar"
        | "agenda.ver"
        | "agenda.criar"
        | "agenda.editar"
        | "agenda.cancelar"
        | "agenda.chegada"
        | "disponibilidade.gerenciar"
        | "financeiro.atendimento_ver"
        | "financeiro.cobranca_gerenciar"
        | "financeiro.receber"
        | "financeiro.estornar"
        | "financeiro.cobranca_cancelar"
        | "financeiro.ver"
        | "prontuario.ver"
        | "prontuario.evoluir"
        | "prontuario.modelos_gerenciar"
        | "financeiro.lancamentos_gerenciar"
        | "financeiro.contas_pagar_gerenciar"
        | "financeiro.categorias_gerenciar"
        | "indicadores.ver"
        | "orcamentos.ver"
        | "orcamentos.gerenciar"
        | "orcamentos.aprovar"
        | "orcamentos.cancelar"
        | "planos.gerenciar"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_permission: [
        "clinica.editar",
        "modulos.criar",
        "equipe.gerenciar",
        "historico.ver",
        "modulo.ver",
        "modulos.editar",
        "modulos.inativar",
        "modulos.excluir",
        "especialidades.criar",
        "especialidades.editar",
        "especialidades.excluir",
        "profissionais.ver",
        "profissionais.criar",
        "profissionais.editar",
        "profissionais.inativar",
        "profissionais.excluir",
        "pacientes.ver",
        "pacientes.criar",
        "pacientes.editar",
        "pacientes.inativar",
        "agenda.ver",
        "agenda.criar",
        "agenda.editar",
        "agenda.cancelar",
        "agenda.chegada",
        "disponibilidade.gerenciar",
        "financeiro.atendimento_ver",
        "financeiro.cobranca_gerenciar",
        "financeiro.receber",
        "financeiro.estornar",
        "financeiro.cobranca_cancelar",
        "financeiro.ver",
        "prontuario.ver",
        "prontuario.evoluir",
        "prontuario.modelos_gerenciar",
        "financeiro.lancamentos_gerenciar",
        "financeiro.contas_pagar_gerenciar",
        "financeiro.categorias_gerenciar",
        "indicadores.ver",
        "orcamentos.ver",
        "orcamentos.gerenciar",
        "orcamentos.aprovar",
        "orcamentos.cancelar",
        "planos.gerenciar",
      ],
    },
  },
} as const
