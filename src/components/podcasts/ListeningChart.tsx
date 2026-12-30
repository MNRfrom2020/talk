

import * as React from "react";
import { Line, LineChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { format, subDays } from "date-fns";
import { BarChart3 } from "lucide-react";

import { usePlayer } from "@/context/PlayerContext";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";

export default function ListeningChart() {
  const { listeningLog } = usePlayer();

  const chartData = React.useMemo(() => {
    const data = [];
    for (let i = 6; i >= 0; i--) {
      const date = subDays(new Date(), i);
      const dateString = format(date, "yyyy-MM-dd");
      const dayName = format(date, "eee");
      const listeningTime = listeningLog[dateString] || 0;
      data.push({
        date: dayName,
        minutes: Math.round(listeningTime / 60),
      });
    }
    return data;
  }, [listeningLog]);

  const totalMinutes = React.useMemo(
    () => chartData.reduce((acc, curr) => acc + curr.minutes, 0),
    [chartData],
  );

  if (totalMinutes === 0) {
    return (
      <Card className="rounded-xl border border-border bg-card">
        <CardHeader>
          <CardTitle className="text-left">Weekly Activity</CardTitle>
          <CardDescription className="text-left">
            No listening activity in the last 7 days.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-4 pt-0">
          <div className="flex flex-col items-center justify-center gap-2">
            <BarChart3 className="h-8 w-8 text-muted-foreground" />
            <p className="text-sm text-muted-foreground text-center">
              Start listening to see your daily stats!
            </p>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      <Card className="rounded-xl border border-border bg-card">
        <CardHeader>
          <CardTitle className="text-left">Weekly Activity</CardTitle>
          <CardDescription>
            You listened for a total of {totalMinutes} {totalMinutes === 1 ? "minute" : "minutes"} in the last 7 days.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-2 pt-0 md:p-6 md:pt-0">
          <ChartContainer
            config={{
              minutes: {
                label: "Minutes",
                color: "hsl(var(--primary))",
              },
            }}
            className="h-[160px] md:h-[200px] w-full max-w-full"
          >
            <LineChart
              accessibilityLayer
              data={chartData}
              margin={{ top: 12, left: 0, right: 12 }}
            >
              <CartesianGrid vertical={false} />
              <XAxis
                dataKey="date"
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                tickFormatter={(value) => value.slice(0, 3)}
              />
              <YAxis
                width={36}
                allowDecimals={false}
                domain={[0, "dataMax"]}
                tickLine={false}
                axisLine={false}
                tickMargin={6}
                tickFormatter={(value) => `${value}m`}
              />
              <ChartTooltip
                cursor={false}
                content={<ChartTooltipContent indicator="dot" />}
              />
              <Line
                dataKey="minutes"
                type="monotone"
                stroke="var(--color-minutes)"
                strokeWidth={2}
                dot={{
                  fill: "var(--color-minutes)",
                }}
                activeDot={{
                  r: 6,
                }}
              />
            </LineChart>
          </ChartContainer>
        </CardContent>
      </Card>
    </>
  );
}
