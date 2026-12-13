import React, { useEffect, useState } from "react";
import { Modal, Form, Input, DatePicker, Select, message } from "antd";
import { useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { api } from "../lib/api";
import { Button } from "./ui/Button";

interface ScheduleVisitModalProps {
  visible: boolean;
  lead?: any;
  customer?: any;
  leads?: any[];
  onClose: () => void;
  onSuccess?: () => void;
}

const addressOf = (target: any) =>
  target?.address || [target?.city, target?.pincode].filter(Boolean).join(" ");

export const ScheduleVisitModal: React.FC<ScheduleVisitModalProps> = ({
  visible,
  lead,
  customer,
  leads,
  onClose,
  onSuccess,
}) => {
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const queryClient = useQueryClient();
  const target = lead || customer;

  useEffect(() => {
    if (visible) {
      form.resetFields();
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
      ["my-route", "sales-leads", "my-leads-summary", "lead"].forEach((key) =>
        queryClient.invalidateQueries({ queryKey: [key] })
      );
      onSuccess?.();
      onClose();
    } catch (err: any) {
      message.error(err.response?.data?.error?.message || "Failed to schedule the visit");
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
              optionFilterProp="label"
              placeholder="Choose a lead"
              options={(leads || [])
                .filter((l) => l.status !== "WON")
                .map((l) => ({ value: l.id, label: `${l.name} (${l.phone})` }))}
              onChange={(id) => form.setFieldsValue({ address: addressOf(leads?.find((l) => l.id === id)) })}
            />
          </Form.Item>
        )}

        <Form.Item name="scheduledAt" label="Date & Time" rules={[{ required: true, message: "Please select a date and time" }]}>
          <DatePicker
            showTime={{ minuteStep: 15 }}
            format="YYYY-MM-DD HH:mm"
            className="w-full"
            disabledDate={(d) => d.isBefore(dayjs(), "day")}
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
