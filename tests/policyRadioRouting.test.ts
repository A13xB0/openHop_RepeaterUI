import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import PolicyEngineSettings from '@/components/configuration/PolicyEngineSettings.vue';
import { useSystemStore } from '@/stores/system';
import { setLocale } from '@/i18n';

const api = vi.hoisted(() => ({
  getPolicyDocument: vi.fn(),
  updatePolicyDocument: vi.fn(),
}));
vi.mock('@/utils/api', () => ({ ApiService: api, default: api }));
vi.mock('@/composables/useUnsavedChanges', () => ({
  useUnsavedChanges: () => ({
    showUnsavedModal: false,
    requestLeave: vi.fn(),
    handleDiscard: vi.fn(),
    handleSave: vi.fn(),
    handleCancel: vi.fn(),
  }),
}));

const RADIOS = [
  { id: 'omni', radio_type: 'sx1262', radio: { frequency: 869618000 } },
  { id: 'yagi', radio_type: 'sx1262', radio: { frequency: 869618000 } },
];

const C0FFEE_RULE = {
  id: 1,
  name: 'C0FFEE via Yagi',
  enabled: true,
  if: {
    all: [
      { field: 'rx_radio_id', op: 'equals', value: 'yagi' },
      { field: 'last_hop', op: 'starts_with', value: 'C0FFEE' },
    ],
  },
  then: { action: 'allow', tx_radios: ['omni'] },
};

async function mountWith(rules: unknown[], radios: unknown[] = RADIOS) {
  const pinia = createPinia();
  setActivePinia(pinia);
  useSystemStore().stats = { config: { radios } } as never;
  api.getPolicyDocument.mockResolvedValue({
    success: true,
    data: {
      policy_engine: { enabled: true, default_action: 'allow', rules, objects: {} },
      groups: { channel_hashes: [], pubkeys: [] },
    },
  });
  api.updatePolicyDocument.mockResolvedValue({ success: true, data: {} });
  const wrapper = mount(PolicyEngineSettings, {
    global: { plugins: [pinia], stubs: { UnsavedChangesModal: true, Spinner: true } },
  });
  await flushPromises();
  await button(wrapper, 'Edit Settings').trigger('click');
  return wrapper;
}

function button(wrapper: VueWrapper, text: string) {
  return wrapper.findAll('button').find((b) => b.text() === text)!;
}

async function savedRules(wrapper: VueWrapper) {
  await button(wrapper, 'Save Changes').trigger('click');
  await flushPromises();
  const calls = api.updatePolicyDocument.mock.calls;
  return calls[calls.length - 1]![0].policy_engine.rules;
}

describe('policy rules that choose radios', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setLocale('en');
  });

  it('shows and keeps the radios a rule names', async () => {
    const wrapper = await mountWith([C0FFEE_RULE]);
    expect(wrapper.get('[data-testid="rule-tx-radios"]').text()).toContain('omni');
    expect((await savedRules(wrapper))[0].then).toEqual(C0FFEE_RULE.then);
  });

  it('picks radios in the rule dialog', async () => {
    const wrapper = await mountWith([C0FFEE_RULE]);
    await button(wrapper, 'Edit').trigger('click');
    await wrapper.get('[data-testid="repeat-on-yagi"]').trigger('change');
    await button(wrapper, 'Save Rule').trigger('click');
    expect((await savedRules(wrapper))[0].then.tx_radios).toEqual(['omni', 'yagi']);
  });

  it('flags radios the node does not have', async () => {
    const wrapper = await mountWith([
      { ...C0FFEE_RULE, then: { action: 'allow', tx_radios: ['link'] } },
    ]);
    await button(wrapper, 'Edit').trigger('click');
    expect(wrapper.get('[data-testid="repeat-on-unknown"]').text()).toContain('link');
  });

  it.each([
    ['last_hop', 'came from'],
    ['next_hop', 'goes to next'],
    ['recipient', 'is for'],
  ])('explains %s and checks its ID is hex', async (field, hint) => {
    const rule = { ...C0FFEE_RULE, if: { field, op: 'starts_with', value: 'C0F' } };
    const wrapper = await mountWith([rule]);
    await button(wrapper, 'Edit').trigger('click');
    expect(wrapper.get('[data-testid="node-hint"]').text()).toContain(hint);
    await button(wrapper, 'Save Rule').trigger('click');
    expect(wrapper.get('.modal-backdrop').text()).toContain('Invalid repeater ID "C0F"');
  });
});
