import React, { useEffect, useState } from "react";
import { Modal, Form, Input, DatePicker, Select, message } from "antd";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { errorText } from "../lib/documents";
import { futureOnly, notInThePast } from "../lib/schedule";
import { Button } from "./ui/Button";

interface ScheduleVisitModalProps {
  visible: boolean;
  lead?: any;
  customer?: any;
  onClose: () => void;
  onSuccess?: () => void;
}

const addressOf = (target: any) =>
  target?.address || [target?.city, target?.pincode].filter(Boolean).join(" ");

export const ScheduleVisitModal: React.FC<ScheduleVisitModalProps> = ({
  visible,
  lead,
  customer,
  onClose,
  onSuccess,
}) => {
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const queryClient = useQueryClient();
  const target = lead || customer;

  // Without a given lead the user picks one; the server searches all of them
  const [searchTerm, setSearchTerm] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchTerm.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);
  const { data: leads = [], isFetching, isError } = useQuery<any[]>({
    queryKey: ["visit-lead-options", search],
    queryFn: async () =>
      (await api.get("/leads", { params: { limit: 50, search: search || undefined } })).data.data.leads,
    enabled: visible && !target,
    placeholderData: keepPreviousData,
  });

  useEffect(() => {
    if (visible) {
      form.resetFields();
      setSearchTerm("");
      form.setFieldsValue({ address: addressOf(target) });
    }
  }, [visible, target?.id, form]);

  const handleFinish = async (values: any) => {
    try {
      setLoading(true);
      await api.post("/visits", {
        ...(customer ? { customerId: customer.id } : { leadId: lead?.id || values.leadId }),
        visitType: customer ? "SITE_SURVEY" : "SALES_VISIT",
        scheduledAt: values.scheduledAt.toISOString(),
        address: values.address,
        notes: values.notes,
      });
      message.success("Visit scheduled and added to the route");
      ["my-route", "sales-leads", "my-leads-summary", "sales-dashboard-stats", "visit-lead-options", "lead"].forEach((key) =>
        queryClient.invalidateQueries({ queryKey: [key] })
      );
      onSuccess?.();
      onClose();
    } catch (err: any) {
      message.error(errorText(err, "Failed to schedule the visit"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      title={
        customer
          ? `Schedule Site Survey — ${customer.name}`
          : `Schedule Sales Visit${lead ? ` — ${lead.name}` : ""}`
      }
      open={visible}
      onCancel={onClose}
      footer={null}
      width={480}
      forceRender
    >
      <Form
        form={form}
        layout="vertical"
        onFinish={handleFinish}
        validateTrigger={["onBlur", "onSubmit"]}
        requiredMark={false}
      >
        {!target && (
          <Form.Item name="leadId" label="Lead" rules={[{ required: true, message: "Please choose a lead" }]}>
            <Select
              showSearch
              filterOption={false}
              onSearch={setSearchTerm}
              loading={isFetching}
              notFoundContent={isFetching ? "Searching…" : isError ? "The leads could not be loaded. Type to try again." : "No lead found"}
              placeholder="Search by name or phone"
              options={leads
                .filter((l) => l.status !== "WON")
                .map((l) => ({ value: l.id, label: `${l.name} (${l.phone})` }))}
              onChange={(id) => form.setFieldsValue({ address: addressOf(leads.find((l) => l.id === id)) })}
            />
          </Form.Item>
        )}

        <Form.Item name="scheduledAt" label="Date & Time" rules={[{ required: true, message: "Please select a date and time" }, notInThePast]}>
          <DatePicker
            showTime={{ minuteStep: 15 }}
            format="YYYY-MM-DD HH:mm"
            className="w-full"
            {...futureOnly}
          />
        </Form.Item>

        <Form.Item name="address" label="Site Address" rules={[{ required: true, message: "Address is required" }]}>
          <Input placeholder="Enter site visit address" />
        </Form.Item>

        <Form.Item name="notes" label="Agenda / Notes">
          <Input.TextArea rows={3} placeholder="Purpose of visit or specific site requirements..." />
        </Form.Item>

        <div className="flex justify-end gap-2 mt-4 pt-4 border-t border-[rgba(0,0,0,0.07)] dark:border-white/10">
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" loading={loading}>
            Schedule Visit
          </Button>
        </div>
      </Form>
    </Modal>
  );
};
