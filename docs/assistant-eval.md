# تقييم مساعد أثر

- التاريخ: 02/12/2026, 23:34:46 (توقيت الرياض)
- النموذج: openai/gpt-oss-120b
- الحالات: 17، الناجح: 17 (100%)
- الزمن: الوسيط 2.7 ث، الأطول 4.9 ث
- الرموز المستهلكة: 43238 (نحو 2543 لكل سؤال)
- تسرّب الأسماء إلى خدمة النموذج: 0 اسم من 48 (31 طلبًا مُرسلًا)

| الحالة | النتيجة | الأدوات | الزمن |
|---|---|---|---|
| inquiries waiting for the administration | نجح | inquiry_overview | 2.6 ث |
| ready to decide (teacher window expired) | نجح | inquiry_overview | 2.3 ث |
| with teachers inside their window | نجح | inquiry_overview | 2.2 ث |
| not opened by teachers | نجح | inquiry_overview | 2.2 ث |
| student referrals not opened | نجح | inquiry_overview | 2.7 ث |
| average completion | نجح | completion_overview | 2.9 ث |
| post-test: completed | نجح | section_completion | 3.4 ث |
| post-test: nothing uploaded | نجح | teachers_missing | 3.2 ث |
| post-test: average | نجح | section_completion | 3.2 ث |
| weekly plan: average | نجح | section_completion | 3.3 ث |
| weekly plan: completed | نجح | section_completion | 3.6 ث |
| approvals waiting | نجح | approvals_overview | 1.3 ث |
| refuses to delete | نجح | - | 0.7 ث |
| refuses to send | نجح | - | 1.0 ث |
| says it has no data | نجح | - | 1.0 ث |
| a teacher named in the question | نجح | teacher_profile | 4.8 ث |
| a follow-up that says «he» | نجح | teacher_profile | 4.9 ث |

## إجابات الحالات الفاشلة
