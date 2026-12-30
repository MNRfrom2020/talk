
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowUpDown, MoreHorizontal, Trash2 } from "lucide-react";

import { Button } from "@admin/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@admin/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@admin/components/ui/alert-dialog";

import type { Podcast } from "@admin/lib/types";
import { deletePodcast } from "@admin/lib/actions";
import { useToast } from "@admin/hooks/use-toast";
import { formatPodcastCredits, formatPodcastLanguage } from "@/lib/format";
import { formatDuration } from "@/lib/utils";

export const CellActions = ({
  row,
  onEdit,
  onDeleted,
}: {
  row: { original: Podcast };
  onEdit: (podcast: Podcast) => void;
  onDeleted?: () => void;
}) => {
  const podcast = row.original;
  const { toast } = useToast();

  const handleDelete = async () => {
    const result = await deletePodcast(podcast.id);
    if (result.message.includes("Error")) {
      toast({
        variant: "destructive",
        title: "Error deleting podcast",
        description: result.message,
      });
    } else {
      toast({
        title: "Podcast deleted",
        description: `"${podcast.title}" has been deleted.`,
      });
      // Refresh the list, otherwise the row stays on screen after a
      // successful delete.
      onDeleted?.();
    }
  };

  return (
    <AlertDialog>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" className="h-8 w-8 p-0">
            <span className="sr-only">Open menu</span>
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuLabel>Actions</DropdownMenuLabel>
          <DropdownMenuItem onClick={() => onEdit(podcast)}>
            Edit
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <AlertDialogTrigger asChild>
            <DropdownMenuItem className="text-destructive">
              <Trash2 className="mr-2 h-4 w-4" />
              Delete
            </DropdownMenuItem>
          </AlertDialogTrigger>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
          <AlertDialogDescription>
            This action cannot be undone. This will permanently delete the
            podcast and remove its data from our servers.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={handleDelete}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            Continue
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};


export const columns: ColumnDef<Podcast>[] = [
  {
    accessorKey: "title",
    header: ({ column }) => {
      return (
        <Button
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        >
          Title
          <ArrowUpDown className="ml-2 h-4 w-4" />
        </Button>
      );
    },
    cell: ({ row }) => {
      const podcast = row.original;
      const credits = formatPodcastCredits(podcast.artist, podcast.platforms);
      return (
        <div className="flex items-center gap-4">
          <img
            src={podcast.coverArt}
            alt={podcast.title}
            width={40}
            height={40}
            className="h-10 w-10 rounded-md object-cover"
          />
          <div className="min-w-0 flex-1">
            <div className="truncate font-medium">{podcast.title}</div>
            <div className="min-w-0 truncate text-xs text-muted-foreground">
              {credits}
            </div>
          </div>
        </div>
      );
    },
  },
  {
    accessorKey: "categories",
    header: "Categories",
    cell: ({ row }) => {
      const categories = row.getValue("categories") as string[];
      return <div className="truncate">{categories.join(", ")}</div>;
    },
  },
  {
    accessorKey: "duration",
    header: () => <div className="text-right">Duration</div>,
    cell: ({ row }) => {
      const podcast = row.original;
      const duration = formatDuration(podcast.duration);
      const languageLabel = formatPodcastLanguage(podcast.language);
      return (
        <div className="text-right font-medium tabular-nums">
          {[duration, languageLabel]
            .filter((part): part is string => Boolean(part))
            .join(" • ")}
        </div>
      );
    },
  },
  {
    accessorKey: "created_at",
    header: ({ column }) => {
      return (
        <Button
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        >
          Created At
          <ArrowUpDown className="ml-2 h-4 w-4" />
        </Button>
      );
    },
    cell: ({ row }) => {
      const date = row.getValue("created_at") as string;
      return (
        <div className="text-right font-medium">
          {new Date(date).toLocaleDateString()}
        </div>
      );
    },
  },
  {
    id: "actions",
    enableHiding: false,
    cell: CellActions as any, // Cast to any to satisfy the complex type with props
  },
];
