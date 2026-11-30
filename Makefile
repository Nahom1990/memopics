.PHONY: install dev up down reset health check build storybook seed format

install:
	pnpm install

dev:
	pnpm dev

up:
	pnpm infra:up

down:
	pnpm infra:down

reset:
	pnpm infra:reset

health:
	pnpm health

check:
	pnpm format:check
	pnpm lint
	pnpm typecheck
	pnpm test
	pnpm build

build:
	pnpm build

storybook:
	pnpm storybook

seed:
	pnpm seed

format:
	pnpm format
